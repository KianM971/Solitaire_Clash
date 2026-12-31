import { expect, test } from "vitest";
import { createDatabase } from "./client.ts";
import { migrateDatabase } from "./migrator.ts";
import { readDatabaseSettings, SettingsError } from "./settings.ts";
import { TEST_CERTIFICATE } from "./test-certificate.ts";

const DATABASE_CA_CERT = Buffer.from(TEST_CERTIFICATE).toString("base64");
const REMOTE = "postgresql://postgres.abc:pass-word@pooler.example:5432/postgres";

function problemsOf(env: Record<string, string>): readonly string[] {
  try {
    readDatabaseSettings(env);
  } catch (error) {
    if (error instanceof SettingsError) return error.problems;
    throw error;
  }
  return [];
}

test("complete settings are read", () => {
  expect(readDatabaseSettings({ DATABASE_URL: REMOTE, DATABASE_CA_CERT })).toEqual({
    connectionString: REMOTE,
    caCertificate: TEST_CERTIFICATE,
  });
  const local = "postgresql://postgres:postgres@localhost:5432/postgres";
  expect(readDatabaseSettings({ DATABASE_URL: local, DATABASE_CA_CERT: "" })).toEqual({
    connectionString: local,
  });
});

test("everything that is missing or wrong is named at once, without its value", () => {
  const missing = ["DATABASE_URL is missing", "DATABASE_CA_CERT is missing"];
  expect(problemsOf({})).toEqual(missing);
  expect(problemsOf({ DATABASE_URL: "", DATABASE_CA_CERT: "" })).toEqual(missing);
  expect(problemsOf({ DATABASE_URL: REMOTE })).toEqual(["DATABASE_CA_CERT is missing"]);

  const wrong: [string, string][] = [
    ["pass-word", "malformed"],
    [REMOTE.replace("postgresql:", "https:"), "malformed"],
    [REMOTE.replace(":pass-word", ""), "malformed"],
    [REMOTE.replace("pass-word", "pass/word"), "percent-encoded"],
    [REMOTE.replace("pass-word", "[YOUR-PASSWORD]"), "placeholder"],
    [REMOTE.replace("5432", "6543"), "session pooler"],
    ["postgresql://postgres:pass-word@localhost:5432/postgres?host=db.example", "malformed"],
  ];
  for (const [url, problem] of wrong) {
    const problems = problemsOf({ DATABASE_URL: url, DATABASE_CA_CERT: "cGFzcy13b3Jk" });
    expect(problems).toEqual([
      expect.stringContaining(problem),
      "DATABASE_CA_CERT is not a certificate file in base64",
    ]);
    expect(problems.join()).not.toMatch(/pass.word|cGFz|abc|example/);
  }
});

test("a database on another computer is never used without encryption", async () => {
  for (const suffix of ["", "?sslmode=disable", "?sslmode=require"]) {
    const connectionString = REMOTE + suffix;
    expect(() => createDatabase({ connectionString })).toThrow("needs a certificate");
    await expect(migrateDatabase({ connectionString })).rejects.toThrow("needs a certificate");
    const db = createDatabase({ connectionString, caCertificate: TEST_CERTIFICATE });
    expect(db.$client.options.ssl).toEqual({ ca: TEST_CERTIFICATE, rejectUnauthorized: true });
    await db.$client.end();
  }
});
