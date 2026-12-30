import { beforeEach, expect, test, vi } from "vitest";
import { Accounts, type AuthProvider, checkLogin, type ProfileStore } from "./accounts.ts";
import { MemoryProfileStore } from "./memory-profiles.ts";

let log: string[];
beforeEach(() => {
  log = [];
  for (const type of ["warn", "error"] as const) {
    vi.spyOn(console, type).mockImplementation((...parts: unknown[]) => {
      log.push(parts.map(String).join(" "));
    });
  }
});

const offline = () => Object.assign(new Error("Offline"), { isTemporary: true });

/** The token is the player id. */
function setUp(
  changes: { auth?: Partial<AuthProvider>; profiles?: Partial<ProfileStore> } = {},
  waits = { databaseWaitMs: 300, saveWaitMs: 300 },
) {
  const memory = new MemoryProfileStore(() => "Player-1234");
  const profiles: ProfileStore = {
    find: (playerId) => memory.find(playerId),
    findOrCreate: (playerId) => memory.findOrCreate(playerId),
    changeName: (playerId, name) => memory.changeName(playerId, name),
    ...changes.profiles,
  };
  const auth: AuthProvider = {
    checkToken: async (token) => ({ ok: true, playerId: String(token), isGuest: false }),
    deleteUser: (playerId) => memory.delete(playerId),
    ...changes.auth,
  };
  return { accounts: new Accounts({ auth, profiles, ...waits }), memory };
}

function createRoom() {
  return {
    onNameChange: vi.fn(),
    leaveMatches: vi.fn(async () => {}),
    onDeleted: vi.fn(),
  };
}

const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const never = () => new Promise<never>(() => {});

test("who logged in just before the deletion cannot enter after it", async () => {
  const { accounts } = setUp();
  const { playerId } = await checkLogin(accounts, "anna");
  await accounts.deleteAccount("anna");
  expect(() => accounts.enter(playerId, createRoom())).toThrow("unauthorized");
  await expect(checkLogin(accounts, "anna")).rejects.toThrow("unauthorized");
  await accounts.deleteAccount("anna");
  expect((await checkLogin(accounts, "ben")).displayName).toBe("Player-1234");
});

test("nobody enters while the account is being deleted, and everybody can if that fails", async () => {
  let fail = (_: Error) => {};
  const deleteUser = vi.fn(
    () =>
      new Promise<void>((_, reject) => {
        fail = reject;
      }),
  );
  const { accounts } = setUp({ auth: { deleteUser } });
  const room = createRoom();
  await checkLogin(accounts, "anna");
  accounts.enter("anna", room);
  const deletions = [accounts.deleteAccount("anna"), accounts.deleteAccount("anna")];
  // At once, and not only after the player's rooms were told.
  expect(() => accounts.enter("anna", createRoom())).toThrow("internal");
  await expect(checkLogin(accounts, "anna")).rejects.toThrow("internal");
  await vi.waitFor(() => expect(deleteUser).toHaveBeenCalledOnce());
  expect(room.leaveMatches).toHaveBeenCalledOnce();

  fail(new Error("Unreachable"));
  for (const deletion of deletions) await expect(deletion).rejects.toThrow("Unreachable");
  expect(room.onDeleted).not.toHaveBeenCalled();
  await checkLogin(accounts, "anna");
  accounts.enter("anna", createRoom());
});

test("the user is deleted after the last match is saved, but does not wait for ever", async () => {
  const deleteUser = vi.fn(async () => {});
  const { accounts, memory } = setUp({ auth: { deleteUser } });
  deleteUser.mockImplementation(() => memory.delete("anna"));
  await checkLogin(accounts, "anna");
  let save = () => {};
  const saving = createRoom();
  saving.leaveMatches.mockReturnValue(
    new Promise((resolve) => {
      save = resolve;
    }),
  );
  accounts.enter("anna", saving);
  const deletion = accounts.deleteAccount("anna");
  await later(50);
  expect(deleteUser).not.toHaveBeenCalled();
  save();
  await deletion;
  expect(saving.onDeleted).toHaveBeenCalledOnce();

  deleteUser.mockImplementation(() => memory.delete("ben"));
  await checkLogin(accounts, "ben");
  const stuck = createRoom();
  stuck.leaveMatches.mockImplementation(never);
  accounts.enter("ben", stuck);
  await accounts.deleteAccount("ben");
  expect(stuck.onDeleted).toHaveBeenCalledOnce();
  expect(log.join()).toContain("not saved yet");
});

test("only the database decides whether the account is gone", async () => {
  // Supabase says yes, but nothing happened here, for example because it is another project.
  const wrong = setUp({ auth: { deleteUser: async () => {} } });
  await checkLogin(wrong.accounts, "anna");
  await expect(wrong.accounts.deleteAccount("anna")).rejects.toThrow("still there");
  await checkLogin(wrong.accounts, "anna");

  // The answer got lost, but the user is gone.
  const lost = setUp({
    auth: {
      async deleteUser(playerId) {
        await lost.memory.delete(playerId);
        throw new Error("No answer");
      },
    },
  });
  await checkLogin(lost.accounts, "anna");
  await lost.accounts.deleteAccount("anna");
  await expect(checkLogin(lost.accounts, "anna")).rejects.toThrow("unauthorized");
});

test("a valid login without a user is refused, and the log says why but not who", async () => {
  const { accounts } = setUp({ profiles: { findOrCreate: async () => null } });
  await expect(checkLogin(accounts, "anna")).rejects.toThrow("unauthorized");
  expect(log.join()).toContain("no such user");
  expect(log.join()).not.toContain("anna");
});

test("a room that a player has left hears nothing more", async () => {
  const { accounts } = setUp();
  await checkLogin(accounts, "anna");
  const [left, open] = [createRoom(), createRoom()];
  const exit = accounts.enter("anna", left);
  accounts.enter("anna", open);
  exit();
  exit();
  expect(await accounts.changeName("anna", "Anna")).toBe(true);
  expect(await accounts.changeName("anna", "Berta")).toBe(false);
  expect(open.onNameChange.mock.calls).toEqual([["Anna"]]);
  await accounts.deleteAccount("anna");
  expect(open.onDeleted).toHaveBeenCalledOnce();
  for (const listener of Object.values(left)) expect(listener).not.toHaveBeenCalled();
});

test("a login waits for a short outage", async () => {
  let failures = 2;
  const { accounts, memory } = setUp(
    {
      profiles: {
        async findOrCreate(playerId) {
          if (failures-- > 0) throw offline();
          return memory.findOrCreate(playerId);
        },
      },
    },
    { databaseWaitMs: 10_000, saveWaitMs: 300 },
  );
  expect(await checkLogin(accounts, "anna")).toMatchObject({ playerId: "anna" });
});

test.each([
  ["cannot be reached", () => Promise.reject(offline())],
  ["hangs", never],
])("a login is refused, but not as a bad one, if the database %s", async (_name, findOrCreate) => {
  const { accounts } = setUp({ profiles: { findOrCreate } });
  await expect(checkLogin(accounts, "secret-token")).rejects.toThrow("internal");
  expect(log.join()).toContain("Login check failed");
  expect(log.join()).not.toContain("secret-token");
});

test("a login is refused, but not as a bad one, if Supabase's keys cannot be loaded", async () => {
  const checkToken = async () => ({ ok: false, reason: "keysUnavailable" }) as const;
  const { accounts } = setUp({ auth: { checkToken } });
  await expect(checkLogin(accounts, "anna")).rejects.toThrow("internal");
});
