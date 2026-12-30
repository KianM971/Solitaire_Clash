import { ErrorCode } from "@colyseus/core";
import { WebSocketTransport } from "@colyseus/ws-transport";
import type { MatchFormat } from "@solitaire-clash/shared";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { SERIES_SEEDS, startPhoneNetwork, startTestServer, TestPlayer } from "./test-helpers.ts";

// The app was closed during a match and starts again. It knows only what it had stored: the
// reconnection token and the ID of a match. Nearly every test uses a server that never notices by
// itself that a silent connection is dead, so no test depends on being faster than the server.

let server: Awaited<ReturnType<typeof startTestServer>>;
let normalServer: Awaited<ReturnType<typeof startTestServer>>;
const networks: Awaited<ReturnType<typeof startPhoneNetwork>>[] = [];

beforeAll(async () => {
  // Expected problems, such as refused tokens, would hide real ones in the output.
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation(() => {});
  }
  const rooms = {
    // Nobody loses here because the computer is busy.
    longGrace: { reconnectGraceMs: 60_000 },
    longBreak: { reconnectGraceMs: 60_000, seriesBreakMs: 2_000 },
    longCountdown: { reconnectGraceMs: 60_000, startDelayMs: 60_000 },
    shortGrace: { reconnectGraceMs: 2_000 },
  };
  normalServer = await startTestServer(rooms, SERIES_SEEDS);
  const transport = WebSocketTransport.prototype as unknown as {
    autoTerminateUnresponsiveClients: () => void;
  };
  const pings = vi.spyOn(transport, "autoTerminateUnresponsiveClients").mockReturnValue();
  server = await startTestServer(rooms, SERIES_SEEDS);
  expect(pings).toHaveBeenCalledTimes(1);
  pings.mockRestore();
});

afterAll(async () => {
  for (const network of networks) network.stop();
  await Promise.all([server.stop(), normalServer.stop()]);
});

/** Whether the server knows that the old connection is dead when the new app arrives. */
type Death = "noticed" | "unnoticed";
const DEATHS: readonly Death[] = ["noticed", "unnoticed"];

/** Anna is on a phone, and Ben has a connection that never fails. */
async function startMatch(roomName: string, format: MatchFormat = "single", { port } = server) {
  const phone = await startPhoneNetwork(port);
  networks.push(phone);
  const anna = await TestPlayer.create(phone.port, "anna", roomName, { format });
  const ben = await TestPlayer.join(port, "ben", anna.room.roomId);
  const [{ matchId }] = await Promise.all([anna.wait("matchFound"), ben.wait("matchFound")]);

  /** Returns what the app had stored. */
  const closeApp = async (death: Death) => {
    if (death === "unnoticed") phone.goSilent();
    else {
      phone.cut();
      await vi.waitFor(() => expect(isAnnaConnected(ben)).toBe(false), { timeout: 4_000 });
    }
    return { token: anna.room.reconnectionToken, matchId };
  };
  return { anna, ben, matchId, closeApp };
}

/** What Ben was told last. */
function isAnnaConnected(ben: TestPlayer): boolean {
  return ben.all("opponentProgress").at(-1)?.connected ?? true;
}

function draw(player: TestPlayer): Promise<void> {
  return player.play({ type: "draw" });
}

describe.concurrent("an app that was closed", () => {
  for (const death of DEATHS) {
    test.each<MatchFormat>(["single", "timeLimit", "bestOf3"])(
      `comes back during a game and plays on (%s, ${death})`,
      async (format) => {
        const { anna, ben, matchId, closeApp } = await startMatch("longGrace", format);
        const found = await anna.wait("matchFound");
        for (let count = 0; count < 3; count++) await draw(anna);
        await anna.undo();
        const { view } = anna;
        const stored = await closeApp(death);
        expect(isAnnaConnected(ben)).toBe(death === "unnoticed");

        const back = await TestPlayer.returnWith(server.port, stored.token);
        back.send("reconnect", { matchId: stored.matchId });
        const snapshot = await back.wait("reconnect");
        const { you, opponents, series, startsAt, endsAt } = found;
        expect(snapshot).toMatchObject({ matchId, format, you, opponents, series });
        expect(snapshot).toMatchObject({ startsAt, endsAt, undoCount: 2, result: null });
        expect(snapshot.state).toEqual(view);

        await draw(back);
        await vi.waitFor(() => expect(isAnnaConnected(ben)).toBe(true), { timeout: 4_000 });
        ben.send("resign", {});
        expect(await back.wait("matchEnd")).toMatchObject({ matchId, winnerId: "guest-anna" });
      },
    );

    test(`comes back in the break between two games (${death})`, async () => {
      const { anna, ben, matchId, closeApp } = await startMatch("longBreak", "bestOf3");
      await draw(anna);
      ben.send("resign", {});
      const end = await anna.wait("matchEnd");
      const stored = await closeApp(death);

      const back = await TestPlayer.returnWith(server.port, stored.token);
      back.send("reconnect", { matchId: stored.matchId });
      const snapshot = await back.wait("reconnect");
      // A busy computer may only get here once the next game has started.
      if (snapshot.matchId === matchId) {
        expect(snapshot.state).toEqual(anna.view);
        expect(snapshot.result).toMatchObject({ winnerId: "guest-anna", endedAt: end.endedAt });
      }
      const next = await back.wait("matchFound");
      expect(next.matchId).not.toBe(matchId);
      expect(next.series).toMatchObject({ gameNumber: 2, result: null });
      expect((await ben.wait("matchFound", 2)).matchId).toBe(next.matchId);
      await draw(back);
    });

    test(`comes back during the countdown (${death})`, async () => {
      const { anna, matchId, closeApp } = await startMatch("longCountdown");
      const stored = await closeApp(death);
      const back = await TestPlayer.returnWith(server.port, stored.token);
      // Without any request, because the app may have been closed before it stored the match ID.
      expect(await back.wait("matchFound")).toEqual(await anna.wait("matchFound"));
      back.send("reconnect", { matchId });
      expect(await back.wait("reconnect")).toEqual(await anna.wait("matchFound"));
      back.send("move", { seq: 0, move: { type: "draw" }, matchId });
      expect(await back.wait("moveRejected")).toMatchObject({ reason: "matchNotRunning" });
    });

    test(`gets the result of a match that ended in the meantime (${death})`, async () => {
      const { anna, ben, closeApp } = await startMatch("longGrace");
      await draw(anna);
      const stored = await closeApp(death);
      ben.send("resign", {});
      const end = await ben.wait("matchEnd");
      const back = await TestPlayer.returnWith(server.port, stored.token);
      back.send("reconnect", { matchId: stored.matchId });
      const { state, result } = await back.wait("reconnect");
      expect(result).toEqual(end);
      expect(end.winnerId).toBe("guest-anna");
      expect(state).toEqual(anna.view);
      expect(await back.wait("rematchUpdate")).toMatchObject({ closed: null });
    });

    test(`comes back to its open invite (${death})`, async () => {
      const phone = await startPhoneNetwork(server.port);
      networks.push(phone);
      const host = await TestPlayer.create(phone.port, "anna", "longGrace");
      const invite = await host.wait("inviteCreated");
      if (death === "unnoticed") {
        // The friend arrives first, so the match starts although the host is not there.
        phone.goSilent();
        await (await TestPlayer.join(server.port, "ben", invite.code)).wait("matchFound");
      } else phone.cut();
      const back = await TestPlayer.returnWith(server.port, host.room.reconnectionToken);
      if (death === "noticed") {
        expect(await back.wait("inviteCreated")).toEqual(invite);
        await TestPlayer.join(server.port, "ben", invite.code);
      }
      expect(await back.wait("matchFound")).toMatchObject({ you: { playerId: "guest-anna" } });
      await draw(back);
    });
  }

  test("is refused after the grace period, always with one of two codes", async () => {
    const { ben, closeApp } = await startMatch("shortGrace");
    const { token } = await closeApp("noticed");
    expect(await ben.wait("matchEnd")).toMatchObject({
      winnerId: "guest-ben",
      forfeit: { playerId: "guest-anna", kind: "disconnect" },
    });
    // The room stays open for a moment, and then it is gone.
    await expect(TestPlayer.returnWith(server.port, token)).rejects.toMatchObject({
      name: "MatchMakeError",
      code: ErrorCode.MATCHMAKE_EXPIRED,
    });
    await vi.waitFor(() => expect(ben.closeCodes).toEqual([4000]), { timeout: 10_000 });
    await expect(TestPlayer.returnWith(server.port, token)).rejects.toMatchObject({
      name: "MatchMakeError",
      code: ErrorCode.MATCHMAKE_INVALID_ROOM_ID,
    });
  });

  test("gets a new token each time, and no other token works or disturbs anyone", async () => {
    const { anna, ben, matchId, closeApp } = await startMatch("longGrace");
    await draw(anna);
    const { token: first } = await closeApp("unnoticed");
    const second = await TestPlayer.returnWith(server.port, first);
    const third = await TestPlayer.returnWith(server.port, second.room.reconnectionToken);
    const tokens = [first, second.room.reconnectionToken, third.room.reconnectionToken];
    expect(new Set(tokens).size).toBe(3);

    const other = await startMatch("longGrace");
    const tokenOf = ({ room }: TestPlayer) => room.reconnectionToken.split(":")[1];
    const { roomId } = anna.room;
    for (const token of [
      ...tokens.slice(0, 2),
      `${roomId}:${tokenOf(other.anna)}`,
      `${roomId}:${anna.room.sessionId}`,
      `${roomId}:made-up`,
    ]) {
      await expect(TestPlayer.returnWith(server.port, token)).rejects.toMatchObject({
        code: ErrorCode.MATCHMAKE_EXPIRED,
      });
    }
    // A player's own token gives them their own seat, never the opponent's.
    const benBack = await TestPlayer.returnWith(server.port, ben.room.reconnectionToken);
    expect((await benBack.wait("matchFound")).you.playerId).toBe("guest-ben");
    third.send("reconnect", { matchId });
    await third.wait("reconnect");
    await draw(third);
    expect(third.closeCodes).toEqual([]);
    expect(other.anna.closeCodes).toEqual([]);
  });

  test("the server notices a silent connection by itself, and only then the grace period starts", async () => {
    const { anna, ben, closeApp } = await startMatch("longGrace", "single", normalServer);
    await draw(anna);
    const silentSince = Date.now();
    const stored = await closeApp("unnoticed");
    await vi.waitFor(() => expect(isAnnaConnected(ben)).toBe(false), { timeout: 20_000 });
    // Colyseus pings every 3 seconds and gives up after two pings without an answer.
    expect(Date.now() - silentSince).toBeGreaterThan(5_000);
    const { graceEndsAt } = await ben.wait("opponentProgress");
    expect(graceEndsAt).toBeGreaterThan(silentSince + 65_000);

    const back = await TestPlayer.returnWith(normalServer.port, stored.token);
    back.send("reconnect", { matchId: stored.matchId });
    expect((await back.wait("reconnect")).state).toEqual(anna.view);
  });
});
