import { createHmac, generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { createLoginCheck, type LoginCheck } from "./login.ts";

// Keys are made fresh for every run. A local server stands in for Supabase.

const PLAYER_ID = "7f0c1c52-5b1e-4a43-9f0e-0a4b8f3f5a11";
const START = 1_800_000_000_000;
const MINUTE = 60_000;

const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
const otherEc = generateKeyPairSync("ec", { namedCurve: "P-256" });
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });

const ecJwk = { ...ec.publicKey.export({ format: "jwk" }), kid: "ec-1", alg: "ES256", use: "sig" };
const rsaJwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "rsa-1", alg: "RS256" };

let server: Server;
let projectUrl: string;
let time: number;
let requests: string[];
let answer: { status: number; body: unknown };
let checkLogin: LoginCheck;

beforeEach(async () => {
  time = START;
  requests = [];
  answer = { status: 200, body: { keys: [ecJwk, rsaJwk] } };
  server = createServer((request, response) => {
    requests.push(request.url ?? "");
    response.writeHead(answer.status, { location: "/elsewhere" });
    response.end(JSON.stringify(answer.body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  projectUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  checkLogin = createLoginCheck({ projectUrl, now: () => time });
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

function goodClaims(): Record<string, unknown> {
  return {
    iss: `${projectUrl}/auth/v1`,
    aud: "authenticated",
    sub: PLAYER_ID,
    role: "authenticated",
    iat: time / 1000,
    exp: time / 1000 + 3600,
  };
}

function makeToken(
  options: { claims?: object; header?: object; privateKey?: KeyObject } = {},
): string {
  const { claims, header, privateKey: key = ec.privateKey } = options;
  const text = [
    encode({ alg: "ES256", typ: "JWT", kid: "ec-1", ...header }),
    encode({ ...goodClaims(), ...claims }),
  ].join(".");
  const signature = sign("sha256", Buffer.from(text), { key, dsaEncoding: "ieee-p1363" });
  return `${text}.${signature.toString("base64url")}`;
}

const accepted = { ok: true, playerId: PLAYER_ID, isGuest: false };
const invalid = { ok: false, reason: "invalidToken" };
const expired = { ok: false, reason: "expiredToken" };
const unavailable = { ok: false, reason: "keysUnavailable" };

describe("accepted tokens", () => {
  test("an ES256 token returns the player id", async () => {
    expect(await checkLogin(makeToken())).toEqual(accepted);
    expect(requests).toEqual(["/auth/v1/.well-known/jwks.json"]);
  });

  test("an RS256 token returns the player id", async () => {
    const token = makeToken({
      header: { alg: "RS256", kid: "rsa-1" },
      privateKey: rsa.privateKey,
    });
    expect(await checkLogin(token)).toEqual(accepted);
  });

  test("the audience may be a list", async () => {
    const token = makeToken({ claims: { aud: ["other", "authenticated"] } });
    expect(await checkLogin(token)).toEqual(accepted);
  });

  test("only a token that says so belongs to a guest", async () => {
    const guest = { ...accepted, isGuest: true };
    expect(await checkLogin(makeToken({ claims: { is_anonymous: true } }))).toEqual(guest);
    for (const is_anonymous of [false, undefined, "true", 1]) {
      expect(await checkLogin(makeToken({ claims: { is_anonymous } }))).toEqual(accepted);
    }
  });

  test("a slash at the end of the project URL does not matter", async () => {
    const check = createLoginCheck({ projectUrl: `${projectUrl}/`, now: () => time });
    expect(await check(makeToken())).toEqual(accepted);
  });
});

describe("refused claims", () => {
  test("a token is refused from the second it expires", async () => {
    const token = makeToken({ claims: { exp: time / 1000 + 1 } });
    expect(await checkLogin(token)).toEqual(accepted);
    time += 1000;
    expect(await checkLogin(token)).toEqual(expired);
  });

  test.each([
    ["another project's issuer", { iss: "https://other.supabase.co/auth/v1" }],
    ["no issuer", { iss: undefined }],
    ["another audience", { aud: "anon" }],
    ["a list without our audience", { aud: ["anon"] }],
    ["no audience", { aud: undefined }],
    ["no expiry", { exp: undefined }],
    ["an expiry that is not a number", { exp: "9999999999" }],
    ["a start in the future", { nbf: START / 1000 + 60 }],
    ["no player id", { sub: undefined }],
    ["an empty player id", { sub: "" }],
    ["a player id that is not a UUID", { sub: "anna" }],
  ])("%s", async (_name, claims) => {
    expect(await checkLogin(makeToken({ claims }))).toEqual(invalid);
  });
});

describe("refused signatures", () => {
  test("changed claims", async () => {
    const [header, , signature] = makeToken().split(".");
    const claims = encode({ ...goodClaims(), sub: "someone-else" });
    expect(await checkLogin(`${header}.${claims}.${signature}`)).toEqual(invalid);
  });

  test("an expired token with a bad signature is invalid, not expired", async () => {
    const token = makeToken({ claims: { exp: 1 }, privateKey: otherEc.privateKey });
    expect(await checkLogin(token)).toEqual(invalid);
  });

  test("another key that claims a known id", async () => {
    expect(await checkLogin(makeToken({ privateKey: otherEc.privateKey }))).toEqual(invalid);
  });

  test("an unknown key id", async () => {
    const token = makeToken({ header: { kid: "ec-2" }, privateKey: otherEc.privateKey });
    expect(await checkLogin(token)).toEqual(invalid);
  });

  test("a signature that was cut short", async () => {
    expect(await checkLogin(makeToken().slice(0, -10))).toEqual(invalid);
  });

  test.each(["none", "None", "HS256", "ES384", undefined])("algorithm %s", async (alg) => {
    expect(await checkLogin(makeToken({ header: { alg } }))).toEqual(invalid);
  });

  test("algorithm none without a signature", async () => {
    const text = `${encode({ alg: "none", kid: "ec-1" })}.${encode(goodClaims())}`;
    expect(await checkLogin(`${text}.`)).toEqual(invalid);
    expect(await checkLogin(text)).toEqual(invalid);
  });

  test("the public key used as an HS256 secret", async () => {
    const text = `${encode({ alg: "HS256", kid: "rsa-1" })}.${encode(goodClaims())}`;
    const secret = rsa.publicKey.export({ format: "pem", type: "spki" });
    const signature = createHmac("sha256", secret).update(text).digest("base64url");
    expect(await checkLogin(`${text}.${signature}`)).toEqual(invalid);
  });

  test("an algorithm that does not belong to the key", async () => {
    const token = makeToken({ header: { alg: "ES256", kid: "rsa-1" }, privateKey: rsa.privateKey });
    expect(await checkLogin(token)).toEqual(invalid);
  });

  test("no key id, or extensions we do not know", async () => {
    expect(await checkLogin(makeToken({ header: { kid: undefined } }))).toEqual(invalid);
    expect(await checkLogin(makeToken({ header: { crit: ["exp"] } }))).toEqual(invalid);
  });

  test.each([undefined, null, 42, {}, "", "a.b.c", "..", `${encode(null)}.${encode(null)}.AAAA`])(
    "not a token: %j",
    async (token) => {
      expect(await checkLogin(token)).toEqual(invalid);
      expect(requests).toEqual([]);
    },
  );
});

describe("loading the keys", () => {
  test("they are loaded once for many logins, then again after 10 minutes", async () => {
    await Promise.all([checkLogin(makeToken()), checkLogin(makeToken())]);
    await checkLogin(makeToken());
    expect(requests).toHaveLength(1);

    time += 10 * MINUTE;
    expect(await checkLogin(makeToken())).toEqual(accepted);
    expect(requests).toHaveLength(2);
  });

  test("a withdrawn key stops working", async () => {
    expect(await checkLogin(makeToken())).toEqual(accepted);
    answer.body = { keys: [rsaJwk] };
    time += 10 * MINUTE;
    expect(await checkLogin(makeToken())).toEqual(invalid);
  });

  test("a new key is picked up, but unknown ids can't cause a request each", async () => {
    await checkLogin(makeToken());
    const token = makeToken({ header: { kid: "ec-2" }, privateKey: otherEc.privateKey });
    const newJwk = { ...otherEc.publicKey.export({ format: "jwk" }), kid: "ec-2" };
    answer.body = { keys: [ecJwk, newJwk] };

    expect(await checkLogin(token)).toEqual(invalid);
    expect(requests).toHaveLength(1);
    time += MINUTE / 2;
    expect(await checkLogin(token)).toEqual(accepted);
    expect(requests).toHaveLength(2);
  });

  test.each([
    ["a server error", { status: 500, body: { keys: [ecJwk] } }],
    ["a redirect", { status: 302, body: { keys: [ecJwk] } }],
    ["an answer without keys", { status: 200, body: {} }],
  ])("nobody gets in on %s, and it recovers", async (_name, badAnswer) => {
    const goodAnswer = answer;
    answer = badAnswer;
    expect(await checkLogin(makeToken())).toEqual(unavailable);
    answer = goodAnswer;
    expect(await checkLogin(makeToken())).toEqual(accepted);
  });

  test("old keys are not used when new ones can't be loaded", async () => {
    await checkLogin(makeToken());
    answer.status = 500;
    time += 10 * MINUTE;
    expect(await checkLogin(makeToken())).toEqual(unavailable);
  });

  test("a project that publishes no usable keys lets nobody in", async () => {
    answer.body = { keys: [{ kty: "oct", kid: "ec-1", k: "c2VjcmV0" }] };
    expect(await checkLogin(makeToken())).toEqual(invalid);
  });
});

test("the project URL must use https, except on this machine", () => {
  expect(() => createLoginCheck({ projectUrl: "http://example.com" })).toThrow("https");
  expect(() => createLoginCheck({ projectUrl: "not a url" })).toThrow();
  expect(() => createLoginCheck({ projectUrl: "https://example.com" })).not.toThrow();
});
