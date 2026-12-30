import { spawnSync } from "node:child_process";
import { connect } from "node:net";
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
function runOnline(script: string, settings: Record<string, string>) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [`src/${script}`], {
    cwd: new URL("..", import.meta.url),
    encoding: "utf8",
    env: { SystemRoot: process.env.SystemRoot, NODE_ENV: "production", PORT: "0", ...settings },
  });
  return { status, output: stdout + stderr };
}

test("production does not start without its settings, and names all of them", () => {
  for (const script of ["main.ts", "release.ts"]) {
    const { status, output } = runOnline(script, {
      SUPABASE_URL: "secret-value",
      RECONNECT_GRACE_SECONDS: "secret-value",
    });
    expect(status).toBe(1);
    expect(output).toContain("start. These settings are missing or wrong:");
    for (const problem of [
      "DATABASE_URL is missing",
      "DATABASE_CA_CERT is missing",
      "SUPABASE_URL is malformed",
      "SUPABASE_SECRET_KEY is missing",
      "RECONNECT_GRACE_SECONDS must be",
    ]) {
      expect(output).toContain(`- ${problem}`);
    }
    expect(output).not.toContain("secret-value");
  }
});

test("a release without a database fails at once, and does not say where it should be", () => {
  const { status, output } = runOnline("release.ts", {
    DATABASE_URL: "postgresql://postgres:secret-value@127.0.0.1:1/postgres", // Nothing is there.
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_SECRET_KEY: "sb_secret_value",
  });
  expect(status).toBe(1);
  expect(output).toContain("The database query failed (ECONNREFUSED)");
  expect(output).not.toMatch(/secret|127\.0\.0\.1/);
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
