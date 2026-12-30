import { SettingsError } from "@solitaire-clash/db";
import { TEST_CERTIFICATE } from "@solitaire-clash/db/test-certificate";
import { expect, test } from "vitest";
import { DEFAULT_MATCH_CONFIG } from "./match/config.ts";
import { readOnlineSettings } from "./online-settings.ts";

const POOLER = "aws-0-eu-central-1.pooler.supabase.com";
const COMPLETE = {
  DATABASE_URL: `postgresql://postgres.abcdef:pass-word@${POOLER}:5432/postgres`,
  DATABASE_CA_CERT: Buffer.from(TEST_CERTIFICATE).toString("base64"),
  SUPABASE_URL: "https://abcdef.supabase.co",
  SUPABASE_SECRET_KEY: "sb_secret_made_up",
};

function problemsWith(env: Record<string, string>): readonly string[] {
  try {
    readOnlineSettings({ ...COMPLETE, ...env });
  } catch (error) {
    if (error instanceof SettingsError) return error.problems;
    throw error;
  }
  return [];
}

test("complete settings are read", () => {
  const { SUPABASE_URL: projectUrl, SUPABASE_SECRET_KEY: secretKey } = COMPLETE;
  expect(readOnlineSettings(COMPLETE)).toEqual({
    database: { connectionString: COMPLETE.DATABASE_URL, caCertificate: TEST_CERTIFICATE },
    supabase: { projectUrl, secretKey },
    match: DEFAULT_MATCH_CONFIG,
    port: 2567,
  });
  const changed = readOnlineSettings({ ...COMPLETE, PORT: "80", MATCH_TIME_LIMIT_SECONDS: "60" });
  expect(changed).toMatchObject({ port: 80, match: { timeLimitMs: 60_000 } });
});

test("everything wrong is named at once, without its value", () => {
  expect(
    problemsWith({
      DATABASE_URL: "",
      SUPABASE_URL: "http://wrong-value.example",
      SUPABASE_SECRET_KEY: "sb_publishable_wrong-value",
      PORT: "wrong-value",
      MATCH_TIME_LIMIT_SECONDS: "wrong-value",
      INVITE_LIFETIME_SECONDS: "0",
    }),
  ).toEqual([
    "DATABASE_URL is missing",
    expect.stringMatching(/^SUPABASE_URL is malformed/),
    expect.stringMatching(/^SUPABASE_SECRET_KEY: .* public one/),
    expect.stringMatching(/^MATCH_TIME_LIMIT_SECONDS must be/),
    expect.stringMatching(/^INVITE_LIFETIME_SECONDS must be/),
    expect.stringMatching(/^PORT must be/),
  ]);
  expect(problemsWith({ SUPABASE_SECRET_KEY: "wrong value" }).join()).not.toContain("wrong value");
});

test("the database of another Supabase project is refused", () => {
  const url = (user: string, host: string) => `postgresql://${user}:pass@${host}:5432/postgres`;
  const different = ["DATABASE_URL and SUPABASE_URL belong to different Supabase projects"];
  expect(problemsWith({ SUPABASE_URL: "https://ghijkl.supabase.co" })).toEqual(different);
  expect(problemsWith({ DATABASE_URL: url("postgres.ghijkl", POOLER) })).toEqual(different);
  expect(problemsWith({ DATABASE_URL: url("postgres", "db.ghijkl.supabase.co") })).toEqual(
    different,
  );
  expect(problemsWith({ DATABASE_URL: url("postgres", "db.abcdef.supabase.co") })).toEqual([]);
  // Addresses of its own say nothing about the project.
  expect(problemsWith({ SUPABASE_URL: "https://login.example" })).toEqual([]);
});
