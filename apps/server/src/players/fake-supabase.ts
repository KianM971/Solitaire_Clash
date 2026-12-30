/** FOR TESTS: a local HTTP server that stands in for Supabase Auth, with keys made on every start. */
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

/** How the server answers a deletion. "lost": it deletes the user, but nobody hears about it. */
type Behavior = "works" | "lost" | "hangs" | number;

export const FAKE_SECRET_KEY = "sb_secret_fake_for_tests";

/** `deleteUser` does what Supabase does in the database. False if there is no such user. */
export async function startFakeSupabase(
  deleteUser: (playerId: string) => Promise<boolean> = async () => true,
) {
  const real = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = { ...real.publicKey.export({ format: "jwk" }), kid: "key-1" };
  const state = { deletion: "works" as Behavior };
  const deletions: { path: string; headers: NodeJS.Dict<string | string[]>; body: string }[] = [];

  const server = createServer(async (request, response) => {
    const { method, url: path = "", headers } = request;
    const answer = (status: number, body: unknown) => {
      response.writeHead(status, { location: "/elsewhere" });
      response.end(JSON.stringify(body));
    };
    if (path === "/auth/v1/.well-known/jwks.json") return answer(200, { keys: [jwk] });
    const playerId = /^\/auth\/v1\/admin\/users\/([^/]+)$/.exec(path)?.[1];
    if (method !== "DELETE" || playerId === undefined) return answer(404, {});
    let body = "";
    for await (const part of request) body += part;
    deletions.push({ path, headers, body });
    if (headers.apikey !== FAKE_SECRET_KEY) return answer(401, {});
    if (state.deletion === "hangs") return;
    if (typeof state.deletion === "number") return answer(state.deletion, { msg: playerId });
    const existed = await deleteUser(playerId);
    if (state.deletion === "lost") return request.socket.destroy();
    answer(existed ? 200 : 404, existed ? {} : { error_code: "user_not_found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const projectUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** An access token like Supabase makes them. `claims` replace or add some. */
  function tokenFor(playerId: string, claims: object = {}, isForged = false): string {
    const seconds = Math.floor(Date.now() / 1000);
    const text = [
      { alg: "ES256", typ: "JWT", kid: "key-1" },
      {
        iss: `${projectUrl}/auth/v1`,
        aud: "authenticated",
        sub: playerId,
        exp: seconds + 3600,
        is_anonymous: true,
        ...claims,
      },
    ]
      .map(encode)
      .join(".");
    const { privateKey: key } = isForged ? other : real;
    const signature = sign("sha256", Buffer.from(text), { key, dsaEncoding: "ieee-p1363" });
    return `${text}.${signature.toString("base64url")}`;
  }

  return {
    settings: { projectUrl, secretKey: FAKE_SECRET_KEY },
    state,
    deletions,
    tokenFor,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
