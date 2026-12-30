import { WebSocketTransport } from "@colyseus/ws-transport";
import type { EconomyEvent, MatchFormat } from "@solitaire-clash/shared";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import type { Economy } from "../economy/index.ts";
import { createDevEconomy } from "./dev-services.ts";
import {
  SERIES_SEEDS,
  startPhoneNetwork,
  startTestServer,
  TestPlayer,
  winningMoves,
} from "./test-helpers.ts";

// Anna is away when her reward is paid. The server never notices by itself that a silent connection
// is dead, and the grace period is long, so no test depends on being faster than the server.

let server: Awaited<ReturnType<typeof startTestServer>>;
const networks: Awaited<ReturnType<typeof startPhoneNetwork>>[] = [];
/** Everything that was paid, in order. */
const paid: { readonly playerId: string; readonly event: EconomyEvent }[] = [];
/** The rewards of these matches wait, as if the database could not be reached. */
const held = new Map<string, Promise<void>>();

beforeAll(async () => {
  for (const method of ["log", "info", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  const inner = createDevEconomy();
  const economy: Economy = {
    ...inner,
    async grantReward(request) {
      await held.get(request.matchId ?? "");
      const granted = await inner.grantReward(request);
      paid.push({ playerId: request.playerId, event: granted.event });
      return granted;
    },
  };
  const transport = WebSocketTransport.prototype as unknown as {
    autoTerminateUnresponsiveClients: () => void;
  };
  const pings = vi.spyOn(transport, "autoTerminateUnresponsiveClients").mockReturnValue();
  server = await startTestServer(
    { longGrace: { reconnectGraceMs: 60_000 } },
    SERIES_SEEDS,
    economy,
  );
  expect(pings).toHaveBeenCalledTimes(1);
  pings.mockRestore();
});

afterAll(async () => {
  for (const network of networks) network.stop();
  await server.stop();
});

/** Whether the server knows that the old connection is dead when the reward is paid. */
type Death = "noticed" | "unnoticed";
const DEATHS: readonly Death[] = ["noticed", "unnoticed"];

async function startMatch(format: MatchFormat = "single") {
  const phone = await startPhoneNetwork(server.port);
  networks.push(phone);
  const anna = await TestPlayer.create(phone.port, "anna", "longGrace", { format });
  const ben = await TestPlayer.join(server.port, "ben", anna.room.roomId);
  const [{ matchId }] = await Promise.all([anna.wait("matchFound"), ben.wait("matchFound")]);

  const closeApp = async (death: Death) => {
    if (death === "unnoticed") phone.goSilent();
    else {
      phone.cut();
      await seenByBen(ben, false);
    }
  };
  return { anna, ben, matchId, closeApp };
}

async function seenByBen(ben: TestPlayer, connected: boolean): Promise<void> {
  await vi.waitFor(
    () => expect(ben.all("opponentProgress").at(-1)?.connected ?? true).toBe(connected),
    { timeout: 10_000 },
  );
}

/** The app starts again, and asks for the match it knows. */
async function comeBack(before: TestPlayer, matchId: string): Promise<TestPlayer> {
  const back = await TestPlayer.returnWith(server.port, before.room.reconnectionToken);
  back.send("reconnect", { matchId });
  await back.wait("reconnect");
  return back;
}

/** Waits until this player's reward for the match is paid. */
function rewardFor(player: "anna" | "ben", matchId: string): Promise<EconomyEvent> {
  return vi.waitFor(
    () => {
      const events = paidFor(matchId).filter(({ playerId }) => playerId === `guest-${player}`);
      if (events[0] === undefined) throw new Error(`Still waiting for ${player}'s reward`);
      return events[0].event;
    },
    { timeout: 10_000, interval: 2 },
  );
}

function paidFor(matchId: string) {
  return paid.filter(({ event }) => event.type === "rewardGranted" && event.matchId === matchId);
}

/** Returns what lets the rewards of this match through. */
function hold(matchId: string): () => void {
  let release = () => {};
  const answer = new Promise<void>((resolve) => {
    release = resolve;
  });
  held.set(matchId, answer);
  return release;
}

async function draw(player: TestPlayer, count = 1): Promise<void> {
  for (let done = 0; done < count; done++) await player.play({ type: "draw" });
}

/** Clears the deal of the first game. */
async function win(player: TestPlayer): Promise<void> {
  const { matchId } = await player.wait("matchFound");
  const start = server.store.starts.find((record) => record.matchId === matchId);
  const seed = SERIES_SEEDS[Number(start?.dealId.replace("dev-", ""))] as string;
  await player.playAll(winningMoves(seed));
}

const typesOf = (player: TestPlayer) => player.received.map(({ type }) => type);

describe.concurrent("a player who comes back after the reward was paid", () => {
  for (const death of DEATHS) {
    test.each<MatchFormat>(["single", "timeLimit"])(
      `gets their own reward once, after the result (%s, ${death})`,
      async (format) => {
        const { anna, ben, matchId, closeApp } = await startMatch(format);
        await draw(anna, 10);
        await closeApp(death);
        await win(ben);
        const reward = await rewardFor("anna", matchId);
        const back = await comeBack(anna, matchId);
        expect(await back.wait("economyEvent")).toEqual(reward);
        await back.sync();
        expect(typesOf(back)).toEqual(["reconnect", "rematchUpdate", "economyEvent", "clockSync"]);
        expect(back.all("reconnect")[0]?.result).toMatchObject({ matchId, winnerId: "guest-ben" });

        // Ben was paid too, and hears nothing about Anna's reward or her return.
        await ben.sync();
        expect(ben.all("economyEvent")).toEqual([await rewardFor("ben", matchId)]);
        expect(paidFor(matchId)).toHaveLength(2);
        expect(anna.all("economyEvent")).toEqual([]);
      },
    );

    test(`gets the reward of a Best of 3 with the ID of its first game (${death})`, async () => {
      const { anna, ben, matchId, closeApp } = await startMatch("bestOf3");
      await draw(ben, 10);
      ben.send("resign", {});
      const [{ matchId: last }] = await Promise.all([
        anna.wait("matchFound", 2),
        ben.wait("matchFound", 2),
      ]);
      await draw(anna);
      await closeApp(death);
      ben.send("resign", {});
      const reward = await rewardFor("anna", last);
      const back = await comeBack(anna, matchId);
      expect(await back.wait("economyEvent")).toEqual(reward);
      await back.sync();
      expect(typesOf(back)).toEqual(["reconnect", "rematchUpdate", "economyEvent", "clockSync"]);
      expect(back.all("reconnect")[0]?.matchId).toBe(last);
      expect(paidFor(last)).toHaveLength(2);
      expect(paidFor(matchId)).toEqual([]);
    });

    test(`gets it without asking, after a win without a move (${death})`, async () => {
      const { anna, ben, matchId, closeApp } = await startMatch();
      await closeApp(death);
      ben.send("resign", {});
      const reward = await rewardFor("anna", matchId);
      // The app may have been closed before it stored the ID of the match.
      const back = await TestPlayer.returnWith(server.port, anna.room.reconnectionToken);
      expect(await back.wait("economyEvent")).toEqual(reward);
      expect(typesOf(back)).toEqual(["matchFound", "rematchUpdate", "economyEvent"]);
    });

    test(`gets nothing if there was no reward (${death})`, async () => {
      for (const reason of ["resigned", "too few moves"]) {
        const { anna, ben, matchId, closeApp } = await startMatch();
        await draw(anna, reason === "resigned" ? 15 : 9);
        if (reason === "resigned") {
          anna.send("resign", {});
          await anna.wait("matchEnd");
        }
        await closeApp(death);
        if (reason !== "resigned") await win(ben);
        await rewardFor("ben", matchId);
        const back = await comeBack(anna, matchId);
        await back.sync();
        expect(back.all("economyEvent")).toEqual([]);
        expect(paidFor(matchId)).toHaveLength(1);
      }
    });
  }

  test("gets it after every return, but not with every snapshot, and it is paid once", async () => {
    const { anna, ben, matchId, closeApp } = await startMatch();
    await draw(anna);
    await closeApp("noticed");
    ben.send("resign", {});
    const reward = await rewardFor("anna", matchId);
    let last = anna;
    for (let count = 0; count < 3; count++) {
      last = await comeBack(last, matchId);
      last.send("reconnect", { matchId });
      await last.wait("reconnect", 2);
      await last.sync();
      expect(last.all("economyEvent")).toEqual([reward]);
    }
    expect(paidFor(matchId)).toHaveLength(1);
  });
});

test("a player who is there at the end gets it once, also after an earlier return", async () => {
  const { anna, ben, matchId, closeApp } = await startMatch();
  await closeApp("noticed");
  const back = await comeBack(anna, matchId);
  await draw(ben, 10);
  await win(back);
  for (const player of [back, ben]) {
    await player.wait("economyEvent");
    player.send("reconnect", { matchId });
    await player.sync();
    expect(player.all("reconnect").at(-1)?.result).toMatchObject({ winnerId: "guest-anna" });
    expect(player.all("economyEvent")).toHaveLength(1);
  }
});

describe.concurrent("a player who comes back before the reward is paid", () => {
  for (const death of DEATHS) {
    test(`gets it once, in the normal way (${death})`, async () => {
      const { anna, ben, matchId, closeApp } = await startMatch();
      const release = hold(matchId);
      await draw(anna);
      await closeApp(death);
      ben.send("resign", {});
      await ben.wait("matchEnd");
      const back = await comeBack(anna, matchId);
      await back.sync();
      expect(back.all("economyEvent")).toEqual([]);
      release();
      expect(await back.wait("economyEvent")).toEqual(await rewardFor("anna", matchId));
      await back.sync();
      expect(back.all("economyEvent")).toHaveLength(1);
      expect(paidFor(matchId)).toHaveLength(1);
    });
  }

  test("gets it again after the snapshot if it was paid before the app had asked", async () => {
    const { anna, ben, matchId, closeApp } = await startMatch();
    const release = hold(matchId);
    await draw(anna);
    await closeApp("noticed");
    ben.send("resign", {});
    await ben.wait("matchEnd");
    const back = await TestPlayer.returnWith(server.port, anna.room.reconnectionToken);
    release();
    const reward = await back.wait("economyEvent");
    back.send("reconnect", { matchId });
    await back.wait("economyEvent", 2);
    // An app that was closed cannot use the first one, because it does not know the match yet.
    expect(typesOf(back)).toEqual(["economyEvent", "reconnect", "rematchUpdate", "economyEvent"]);
    expect(back.all("economyEvent")).toEqual([reward, reward]);
  });
});

describe.concurrent("a player who comes back to a rematch", () => {
  test.each(["before", "during", "after"] as const)(
    "never gets the reward of the first match, which was paid %s the second one",
    async (when) => {
      const { anna, ben, matchId: first, closeApp } = await startMatch();
      const release = when === "before" ? () => {} : hold(first);
      ben.send("resign", {});
      await Promise.all([anna.wait("rematchUpdate"), ben.wait("rematchUpdate")]);
      if (when === "before") await anna.wait("economyEvent");
      for (const player of [anna, ben]) player.send("rematch", { matchId: first, wanted: true });
      const [{ matchId: second }] = await Promise.all([
        anna.wait("matchFound", 2),
        ben.wait("matchFound", 2),
      ]);
      await draw(anna);
      await closeApp("noticed");
      if (when === "during") {
        release();
        await rewardFor("anna", first);
      }
      const back = await comeBack(anna, first);
      await back.sync();
      expect(back.all("reconnect")[0]).toMatchObject({ matchId: second, result: null });
      expect(back.all("economyEvent")).toEqual([]);

      await seenByBen(ben, true);
      await back.loseConnection();
      await seenByBen(ben, false);
      ben.send("resign", {});
      const reward = await rewardFor("anna", second);
      if (when === "after") {
        release();
        await rewardFor("anna", first);
      }
      const again = await comeBack(back, first);
      expect(await again.wait("economyEvent")).toEqual(reward);
      await again.sync();
      expect(again.all("economyEvent")).toHaveLength(1);
      expect([paidFor(first), paidFor(second)].map(({ length }) => length)).toEqual([1, 1]);
    },
  );
});
