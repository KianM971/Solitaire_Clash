import { spawn } from "node:child_process";
import { type AddressInfo, connect, createServer } from "node:net";
import { TEST_CERTIFICATE } from "@solitaire-clash/db/test-certificate";
import { afterEach, expect, test, vi } from "vitest";
import { DEFAULT_MATCH_CONFIG, readMatchConfig } from "./match/config.ts";
import {
  createDevAccounts,
  createDevDeals,
  createDevEconomy,
  createDevServices,
} from "./match/dev-services.ts";
import { startMatch, startTestServer, WINNING_MOVES } from "./match/test-helpers.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

test("malformed and oversized requests do not stop the server", async () => {
  const { port, stop } = await startTestServer();
  const upgrade =
    "Connection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\n" +
    "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n";
  const post = "POST /matchmake/create/friendMatch HTTP/1.1\r\nHost: x\r\n";
  try {
    for (const request of [
      "GET /health HTTP/1.1\r\nHost: a b\r\n\r\n",
      "TRACE /health HTTP/1.1\r\nHost: x\r\n\r\n",
      `GET :99999999 HTTP/1.1\r\nHost: x\r\n${upgrade}\r\n`,
      "GET /health HTTP/1.1\r\nHost: x\r\nX-Forwarded-Proto: a b\r\n\r\n",
      `${post}Content-Length: 99999\r\n\r\n{`,
      `${post}Transfer-Encoding: chunked\r\n\r\n1\r\n{\r\n`,
    ]) {
      expect(await sendRaw(port, request)).toMatch(/^HTTP\/1.1 400/);
    }
    const health = await fetch(`http://127.0.0.1:${port}/health`);
    expect(health.status).toBe(200);
    expect(await health.json()).toEqual({ status: "ok" });
  } finally {
    await stop();
  }
});

function sendRaw(port: number, request: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let answer = "";
    const socket = connect(port, "127.0.0.1", () => socket.write(request));
    socket.on("data", (data) => {
      answer += data;
    });
    socket.on("error", reject);
    socket.on("close", () => resolve(answer));
  });
}

test("a server that shuts down ends its matches without a winner", async () => {
  const { port, store, stop } = await startTestServer();
  const [anna, ben] = await startMatch(port);
  await anna.playAll(WINNING_MOVES.slice(0, 5));
  await stop();
  await vi.waitFor(() => expect([...anna.closeCodes, ...ben.closeCodes]).toEqual([4001, 4001]));
  for (const player of [anna, ben]) {
    expect(player.all("matchEnd")).toMatchObject([{ winnerId: null, reason: "aborted" }]);
  }
  expect(store.moves).toHaveLength(5);
  expect(store.ends).toEqual([]);
});

/** Runs one of the scripts for production until it ends, with only these settings. */
async function runOnline(script: string, settings: Record<string, string>) {
  const child = spawn(process.execPath, [`src/${script}`], {
    cwd: new URL("..", import.meta.url),
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: "production", PORT: "0", ...settings },
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (data) => {
      output += data;
    });
  }
  const status = await new Promise((resolve) => child.on("close", resolve));
  return { status, output };
}

const SCRIPTS = ["main.ts", "release.ts"];

/** Every value has a part that must never be seen. */
const SETTINGS = {
  DATABASE_URL: "postgresql://user-hidden:pass-hidden@host-hidden.example:5432/name-hidden",
  DATABASE_CA_CERT: Buffer.from(TEST_CERTIFICATE).toString("base64"),
  SUPABASE_URL: "https://project-hidden.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_hidden",
};

test("production does not start without its settings, and names all of them", async () => {
  for (const script of SCRIPTS) {
    const { status, output } = await runOnline(script, { RECONNECT_GRACE_SECONDS: "hidden" });
    expect(status).toBe(1);
    expect(output).toContain("start. These settings are missing or wrong:");
    for (const problem of [
      "DATABASE_URL is missing",
      "DATABASE_CA_CERT is missing",
      "SUPABASE_URL is missing",
      "SUPABASE_SECRET_KEY is missing",
      "RECONNECT_GRACE_SECONDS must be",
    ]) {
      expect(output).toContain(`- ${problem}`);
    }
    expect(output).not.toContain("hidden");
  }
});

test("values in the wrong settings are never shown", async () => {
  const names = Object.keys(SETTINGS);
  const values = Object.values(SETTINGS);
  const runs = [1, 2, 3].flatMap((shift) =>
    SCRIPTS.map(async (script) => {
      const swapped = names.map((name, index) => [name, values[(index + shift) % 4] as string]);
      const { status, output } = await runOnline(script, Object.fromEntries(swapped));
      expect(status).toBe(1);
      for (const name of names) expect(output).toContain(`- ${name}`);
      expect(output).not.toMatch(/hidden/);
      expect(output).not.toContain(SETTINGS.DATABASE_CA_CERT.slice(0, 20));
    }),
  );
  await Promise.all(runs);
});

test("a database that refuses the login stops the start, and nothing it says is shown", async () => {
  const text = 'SFATAL\0C28P01\0Mpassword authentication failed for user "user-hidden"\0\0';
  const refusal = Buffer.from(`E....${text}`);
  refusal.writeInt32BE(text.length + 4, 1);
  const database = createServer((socket) => {
    socket.on("error", () => {});
    socket.once("data", () => socket.end(refusal));
  });
  await new Promise<void>((resolve) => database.listen(0, "127.0.0.1", resolve));
  const { port } = database.address() as AddressInfo;
  const DATABASE_URL = `postgresql://user-hidden:pass-hidden@127.0.0.1:${port}/name-hidden`;
  try {
    for (const [certificate, code] of [
      ["", "28P01"],
      // It has no encryption, so it does not even get the user's name.
      [SETTINGS.DATABASE_CA_CERT, "SSL_NOT_SUPPORTED"],
    ] as const) {
      for (const script of SCRIPTS) {
        const settings = { ...SETTINGS, DATABASE_URL, DATABASE_CA_CERT: certificate };
        const { status, output } = await runOnline(script, settings);
        expect(status).toBe(1);
        expect(output).toContain(` start. The database query failed (${code})`);
        expect(output.trim().split("\n")).toHaveLength(1);
        expect(output).not.toMatch(/hidden|127\.0\.0\.1/);
      }
    }
  } finally {
    database.close();
  }
});

test("guest login and artificial deals are impossible in production", () => {
  vi.stubEnv("NODE_ENV", "production");
  expect(() => createDevAccounts()).toThrow("Development only");
  expect(() => createDevDeals()).toThrow("Development only");
  expect(() => createDevEconomy()).toThrow("Development only");
  expect(() => createDevServices()).toThrow("Development only");
});

test("match settings come from the environment", () => {
  expect(readMatchConfig({})).toEqual(DEFAULT_MATCH_CONFIG);
  expect(DEFAULT_MATCH_CONFIG.timeLimitMs).toBe(600_000);
  expect(
    readMatchConfig({ MATCH_TIME_LIMIT_SECONDS: "300", RECONNECT_GRACE_SECONDS: "20" }),
  ).toEqual({ ...DEFAULT_MATCH_CONFIG, timeLimitMs: 300_000, reconnectGraceMs: 20_000 });
  for (const value of ["abc", "0", "-5", "1e9"]) {
    expect(() => readMatchConfig({ MATCH_TIME_LIMIT_SECONDS: value })).toThrow("MATCH_TIME_LIMIT");
  }
});
