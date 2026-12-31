/** Logging in with tokens like those of Supabase, and the player's name, with real rooms. */
import { randomUUID } from "node:crypto";
import { eq, profiles, wallets } from "@solitaire-clash/db";
import { createTestDatabase, createUnreliableDatabase } from "@solitaire-clash/db/test-database";
import { DEFAULT_COSMETICS, FRIEND_MATCH_ROOM, parsePlayerName } from "@solitaire-clash/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { createClient, startMatch } from "../match/test-helpers.ts";
import { startFakeSupabase } from "../players/fake-supabase.ts";
import { createSupabaseAuth } from "../players/supabase-auth.ts";
import { createOnlineServices } from "./online-services.ts";
import { openAccount, startOnlineServer, type TestDatabase, useDeals } from "./test-helpers.ts";

type OnlineServer = Awaited<ReturnType<typeof startOnlineServer>>;

let t: TestDatabase;
let supabase: Awaited<ReturnType<typeof startFakeSupabase>>;
let server: OnlineServer;
let log: string[];

beforeAll(async () => {
  t = await createTestDatabase();
  await useDeals(
    t.db,
    ["a", "b", "c"].map((digit) => digit.repeat(64)),
  );
  supabase = await startFakeSupabase();
  for (const type of ["info", "warn", "error"] as const) {
    vi.spyOn(console, type).mockImplementation((...parts: unknown[]) => {
      log.push(parts.map((part) => (part instanceof Error ? part.stack : String(part))).join(" "));
    });
  }
}, 60_000);
afterAll(async () => {
  await supabase.stop();
  await t.client.close();
});
beforeEach(async () => {
  log = [];
  server = await start();
});
afterEach(() => server.stop());

const start = (db = t.db, waits = {}) =>
  startOnlineServer(db, {}, {}, createSupabaseAuth(supabase.settings), waits);

/** A user in Supabase who never opened the game. */
async function addUser(): Promise<string> {
  const id = randomUUID();
  await t.client.query("insert into auth.users (id) values ($1)", [id]);
  return id;
}

const open = (token: string, { port }: OnlineServer = server) => openAccount(port, "", token);
const joinMatch = (token: string) => {
  const client = createClient(server.port, "");
  client.auth.token = token;
  return client.create(FRIEND_MATCH_ROOM);
};
const profileRows = (id: string) => t.db.select().from(profiles).where(eq(profiles.id, id));

test("the first login creates the profile and the wallet, and the next one finds them", async () => {
  const playerId = await addUser();
  const account = await open(supabase.tokenFor(playerId));
  const { profile, balances, items, equipped } = await account.wait("account");
  expect(profile).toEqual({
    playerId,
    displayName: expect.stringMatching(/^Player-[1-9]\d{3}$/),
    isGuest: true,
    canChangeName: true,
  });
  expect(parsePlayerName(profile.displayName)).toBe(profile.displayName);
  expect({ balances, items, equipped }).toEqual({
    balances: { coins: 0, gems: 0, xp: 0 },
    items: [],
    equipped: DEFAULT_COSMETICS,
  });
  account.room.send("claimDaily", {});
  await account.waitFor({ balances: { coins: 25, gems: 0, xp: 0 } });
  const again = await open(supabase.tokenFor(playerId));
  expect((await again.wait("account")).profile).toEqual(profile);
});

test("many first logins at once all succeed and make one profile", async () => {
  const playerId = await addUser();
  const token = supabase.tokenFor(playerId);
  const accounts = await Promise.all([open(token), joinMatch(token), open(token), open(token)]);
  expect(accounts).toHaveLength(4);
  const rows = await profileRows(playerId);
  expect(rows).toHaveLength(1);
  expect(await t.db.select().from(wallets).where(eq(wallets.playerId, playerId))).toHaveLength(1);
  const account = await open(token);
  expect((await account.wait("account")).profile.displayName).toBe(rows[0]?.displayName);
});

test("a login that is not proven is refused and leaves nothing behind", async () => {
  const playerId = await addUser();
  const tokens = [
    supabase.tokenFor(playerId, { exp: Math.floor(Date.now() / 1000) - 1 }),
    supabase.tokenFor(playerId, {}, true),
    supabase.tokenFor(playerId, { aud: "anon" }),
    supabase.tokenFor(playerId, { iss: "https://other.supabase.co/auth/v1" }),
    `guest:${playerId}`,
  ];
  for (const token of tokens) {
    await expect(open(token)).rejects.toThrow("unauthorized");
    await expect(joinMatch(token)).rejects.toThrow("unauthorized");
    expect(log.join("\n")).not.toContain(token);
  }
  expect(log.join("\n")).not.toContain(playerId);
  expect(await profileRows(playerId)).toEqual([]);
});

test("a guest who adds Apple keeps coins, items and the name", async () => {
  const playerId = await addUser();
  const guest = await open(supabase.tokenFor(playerId));
  guest.room.send("claimDaily", {});
  await guest.waitFor({ balances: { coins: 25, gems: 0, xp: 0 } });
  guest.room.send("buyProduct", { purchaseId: "p", productId: "back.candy" });
  await guest.waitFor({ items: [{ itemId: "back.candy", count: 1 }] });
  guest.room.send("setDisplayName", { displayName: "Anna" });
  await vi.waitFor(() =>
    expect(guest.all("account").at(-1)?.profile).toMatchObject({ displayName: "Anna" }),
  );
  const { profile, balances, items } = await guest.wait("account");

  const member = await open(supabase.tokenFor(playerId, { is_anonymous: false }));
  // Adding Apple does not give another change of the name.
  expect(await member.wait("account")).toMatchObject({
    profile: { ...profile, isGuest: false, canChangeName: false },
    balances,
    items,
  });
});

test("a lost database refuses a login clearly, and later it works", async () => {
  const playerId = await addUser();
  let isOut = true;
  const db = createUnreliableDatabase(t.client, () => (isOut ? "begin" : null));
  const broken = await start(db, { databaseWaitMs: 300 });
  try {
    const token = supabase.tokenFor(playerId);
    await expect(open(token, broken)).rejects.toThrow("internal");
    expect(log.join("\n")).toContain("Login check failed");
    expect(log.join("\n")).not.toMatch(/db\.example|5432/);
    expect(log.join("\n")).not.toContain(token);
    isOut = false;
    await (await open(token, broken)).wait("account");
  } finally {
    await broken.stop();
  }
});

test("everything for main.ts comes from a database and two settings", async () => {
  const playerId = await addUser();
  const { accounts } = createOnlineServices(t.db, supabase.settings);
  expect(await accounts.logIn(supabase.tokenFor(playerId))).toMatchObject({ playerId });
  expect(() => createOnlineServices(t.db, { ...supabase.settings, secretKey: "" })).toThrow(
    "secret Supabase key",
  );
});

describe("the player's name", () => {
  const change = (account: Awaited<ReturnType<typeof open>>, displayName: string) =>
    account.room.send("setDisplayName", { displayName });
  const refusal = (reason: string) => ({ request: "setDisplayName", reason });

  test("can be changed once, also not again after a restart", async () => {
    const playerId = await addUser();
    const token = supabase.tokenFor(playerId);
    const anna = await open(token);
    const { profile } = await anna.wait("account");
    change(anna, "x");
    expect(await anna.wait("accountError")).toEqual(refusal("invalidName"));
    // The automatic name is the player's name already, so this is no change.
    change(anna, profile.displayName);
    expect((await anna.wait("account", 2)).profile).toEqual(profile);
    change(anna, "  Anna  B ");
    const changed = { ...profile, displayName: "Anna B", canChangeName: false };
    expect((await anna.wait("account", 3)).profile).toEqual(changed);
    change(anna, "Berta");
    expect(await anna.wait("accountError", 2)).toEqual(refusal("nameAlreadyChanged"));

    await server.stop();
    server = await start();
    const later = await open(token);
    expect((await later.wait("account")).profile).toEqual(changed);
    change(later, "Berta");
    expect(await later.wait("accountError")).toEqual(refusal("nameAlreadyChanged"));
    change(later, "Anna B");
    expect((await later.wait("account", 2)).profile).toEqual(changed);
  });

  test("of two changes at once exactly one succeeds, and every device shows it", async () => {
    const token = supabase.tokenFor(await addUser());
    const devices = [await open(token), await open(token)] as const;
    await Promise.all(devices.map(({ wait }) => wait("account")));
    change(devices[0], "Anna");
    change(devices[1], "Berta");
    const names = await Promise.all(
      devices.map(async ({ wait }) => (await wait("account", 2)).profile.displayName),
    );
    expect(["Anna", "Berta"]).toContain(names[0]);
    expect(names[1]).toBe(names[0]);
    const loser = devices[names[0] === "Anna" ? 1 : 0];
    expect(await loser.wait("accountError")).toEqual(refusal("nameAlreadyChanged"));
    const winner = devices[names[0] === "Anna" ? 0 : 1];
    expect(winner.all("accountError")).toEqual([]);
  });

  test("a running match keeps the old name, and the rematch has the new one", async () => {
    const ids = { anna: await t.addPlayer(), ben: await t.addPlayer() };
    const { port, stop } = await startOnlineServer(t.db, ids);
    try {
      const [anna, ben] = await startMatch(port);
      const account = await openAccount(port, "ben");
      change(account, "Benjamin");
      await vi.waitFor(() =>
        expect(account.all("account").at(-1)?.profile.displayName).toBe("Benjamin"),
      );
      const { matchId } = await anna.wait("matchFound");
      anna.send("reconnect", { matchId });
      expect((await anna.wait("reconnect")).opponents[0]?.displayName).toBe("Player");
      ben.send("resign", {});
      await Promise.all([anna.wait("rematchUpdate"), ben.wait("rematchUpdate")]);
      for (const player of [anna, ben]) player.send("rematch", { matchId, wanted: true });
      expect((await anna.wait("matchFound", 2)).opponents[0]?.displayName).toBe("Benjamin");
      expect((await ben.wait("matchFound", 2)).you.displayName).toBe("Benjamin");
    } finally {
      await stop();
    }
  });
});
