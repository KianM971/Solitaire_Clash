import { inspect } from "node:util";
import { afterEach, beforeEach, expect, test } from "vitest";
import { startFakeSupabase } from "./fake-supabase.ts";
import { createSupabaseAuth } from "./supabase-auth.ts";

const PLAYER_ID = "7f0c1c52-5b1e-4a43-9f0e-0a4b8f3f5a11";

let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
/** Who still exists. */
let users: Set<string>;
beforeEach(async () => {
  users = new Set([PLAYER_ID]);
  supabase = await startFakeSupabase(async (playerId) => users.delete(playerId));
});
afterEach(() => supabase.stop());

/** The message of the error, which must not say who it was about or how to get in. */
async function problemOf(work: Promise<unknown>): Promise<string> {
  const error: Error = await work.then(
    () => Promise.reject(new Error("It should have failed")),
    (error) => error,
  );
  const text = `${error.stack} ${String(error.cause)}`;
  expect(text).not.toContain(supabase.settings.secretKey);
  expect(text).not.toContain(PLAYER_ID);
  return error.message;
}

test("deletes the user for good, and a second time is fine", async () => {
  const { deleteUser, checkToken } = createSupabaseAuth(supabase.settings);
  await deleteUser(PLAYER_ID);
  expect(users.size).toBe(0);
  await deleteUser(PLAYER_ID);
  expect(supabase.deletions).toHaveLength(2);
  expect(supabase.deletions[0]?.path).toBe(`/auth/v1/admin/users/${PLAYER_ID}`);
  expect(JSON.parse(supabase.deletions[0]?.body ?? "")).toEqual({ should_soft_delete: false });
  // Such a key is not a token, and Supabase refuses it as one.
  expect(supabase.deletions[0]?.headers.authorization).toBeUndefined();
  expect(await checkToken(supabase.tokenFor(PLAYER_ID))).toEqual({
    ok: true,
    playerId: PLAYER_ID,
    isGuest: true,
  });
});

/** One of the older keys, which are tokens. */
const olderKey = (role: string) =>
  `aaa.${Buffer.from(JSON.stringify({ role })).toString("base64url")}.c-c_c`;

test("an older service_role key is sent as a token too", async () => {
  const secretKey = olderKey("service_role");
  const { deleteUser } = createSupabaseAuth({ ...supabase.settings, secretKey });
  expect(await problemOf(deleteUser(PLAYER_ID))).toContain("HTTP 401");
  expect(supabase.deletions[0]?.headers).toMatchObject({
    apikey: secretKey,
    authorization: `Bearer ${secretKey}`,
  });
});

test.each([302, 401, 500])("HTTP %s is an error", async (status) => {
  supabase.state.deletion = status;
  const { deleteUser } = createSupabaseAuth(supabase.settings);
  await problemOf(deleteUser(PLAYER_ID));
  expect(users.size).toBe(1);
  expect(supabase.deletions).toHaveLength(1);
});

test("no answer, a late answer and no server are errors", async () => {
  supabase.state.deletion = "lost";
  const { deleteUser } = createSupabaseAuth(supabase.settings, 200);
  expect(await problemOf(deleteUser(PLAYER_ID))).toContain("could not be reached");
  supabase.state.deletion = "hangs";
  expect(await problemOf(deleteUser(PLAYER_ID))).toContain("could not be reached");
  const nobody = { ...supabase.settings, projectUrl: "http://127.0.0.1:1" };
  const { deleteUser: deleteNowhere } = createSupabaseAuth(nobody);
  expect(await problemOf(deleteNowhere(PLAYER_ID))).toContain("could not be reached");
});

test.each(["", " ", "sb_secret_a\n", "sb_secret_ä", "a b"])(
  "the server does not start with the malformed key %j, and does not quote it",
  (secretKey) => {
    expect(() => createSupabaseAuth({ ...supabase.settings, secretKey })).toThrow(
      /^The secret Supabase key is missing or malformed$/,
    );
  },
);

test("the server does not start with the public key or an unsafe address", () => {
  const { settings } = supabase;
  const publicKey = { ...settings, secretKey: "sb_publishable_abc" };
  expect(() => createSupabaseAuth(publicKey)).toThrow("is the public one");
  for (const secretKey of [olderKey("anon"), "aaa.bbb.ccc", "something"]) {
    expect(() => createSupabaseAuth({ ...settings, secretKey })).toThrow("not the secret one");
  }
  expect(() => createSupabaseAuth({ ...settings, projectUrl: "http://example.com" })).toThrow(
    "https",
  );
});

test("a key that ended up in the setting for the address is not shown", () => {
  const { secretKey } = supabase.settings;
  try {
    createSupabaseAuth({ projectUrl: secretKey, secretKey });
    expect.unreachable();
  } catch (error) {
    expect((error as Error).message).toBe("The Supabase project URL is malformed");
    expect(inspect(error, { showHidden: true })).not.toContain(secretKey);
  }
});
