import {
  type FriendMatchOptions,
  NO_TRANSFORM,
  type ServerMessages,
} from "@solitaire-clash/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seedNumber } from "../../testing/deals.ts";
import { InviteError, inviteErrorText } from "../invite/inviteApi.ts";
import { parseInviteUrl } from "../invite/inviteLink.ts";
import type { MatchTransport } from "../transport.ts";
import { FAKE_EXPIRED_INVITE_CODE, FakeInviteApi } from "./fakeInviteApi.ts";

const LATENCY = 50;

function api(random: () => number = Math.random) {
  return new FakeInviteApi({
    friendJoinDelayMs: 2000,
    joinDelayMs: 300,
    random,
    connection: {
      server: {
        seed: seedNumber(1),
        transform: NO_TRANSFORM,
        startDelayMs: 1000,
        timeLimitMs: null,
        bot: { enabled: false },
      },
      link: { latencyMs: LATENCY, jitterMs: 0 },
    },
  });
}

function listen(transport: MatchTransport) {
  const found: ServerMessages["matchFound"][] = [];
  transport.onMessage("matchFound", (message) => found.push(message));
  return found;
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("fake invite API", () => {
  it("mints a code and a link that parses back to it", async () => {
    const invites = api();
    const { invite, connection } = await invites.createInvite();
    expect(invite.code).toMatch(/^[A-Z2-9]{6}$/);
    expect(parseInviteUrl(invite.link)).toBe(invite.code);
    expect(invites.mintedCodes()).toEqual([invite.code]);
    connection.transport.leave();
  });

  it("mints a new code every time", async () => {
    // A random source that repeats itself, to force a collision.
    const values = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
    let index = 0;
    const invites = api(() => values[index++ % values.length] ?? 0);
    const first = await invites.createInvite();
    const second = await invites.createInvite();
    expect(first.invite.code).not.toBe(second.invite.code);
    first.connection.transport.leave();
    second.connection.transport.leave();
  });

  it("starts an unrated friend match when the simulated friend joins", async () => {
    const { connection } = await api().createInvite();
    const found = listen(connection.transport);
    vi.advanceTimersByTime(1999 + LATENCY);
    expect(found).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(found).toHaveLength(1);
    const [snapshot] = found;
    expect(snapshot?.mode).toBe("friend");
    expect(snapshot?.you.rating).toBeNull();
    expect(snapshot?.opponents[0]?.displayName).toBe("Simulated friend");
    expect(snapshot?.opponents[0]?.isGhost).toBe(false);
    expect(connection.dev).not.toBeNull();
    connection.transport.leave();
  });

  it("plays the format the host chose, with its time limit", async () => {
    const invites = new FakeInviteApi({
      friendJoinDelayMs: 0,
      joinDelayMs: 0,
      connection: {
        server: { transform: NO_TRANSFORM, bot: { enabled: false } },
        link: { latencyMs: LATENCY, jitterMs: 0 },
      },
    });
    const play = async (connection: { transport: MatchTransport }) => {
      const found = listen(connection.transport);
      vi.advanceTimersByTime(LATENCY);
      const [snapshot] = found;
      if (snapshot === undefined) throw new Error("No matchFound");
      const { format, mode, startsAt, endsAt } = snapshot;
      return { connection, played: { format, mode, limitMs: (endsAt ?? 0) - startsAt } };
    };
    const single = { format: "single", mode: "friend", limitMs: 600_000 };
    const unknown = { format: "toString" } as unknown as FriendMatchOptions;
    for (const options of [undefined, { format: "single" }, unknown] as const) {
      const { connection } = await invites.createInvite(options);
      expect((await play(connection)).played).toEqual(single);
      connection.transport.leave();
    }
    expect((await play(await invites.joinInvite("K7QX2M"))).played).toEqual(single);

    const series = await invites.createInvite({ format: "bestOf3" });
    expect((await play(series.connection)).played).toEqual({ ...single, format: "bestOf3" });
    series.connection.transport.leave();

    const { connection } = await invites.createInvite({ format: "timeLimit" });
    const ended: ServerMessages["matchEnd"][] = [];
    connection.transport.onMessage("matchEnd", (message) => ended.push(message));
    expect((await play(connection)).played).toEqual({
      format: "timeLimit",
      mode: "friend",
      limitMs: 120_000,
    });
    vi.advanceTimersByTime(3000 + 120_000 - 1);
    expect(ended).toEqual([]);
    vi.advanceTimersByTime(LATENCY + 1);
    expect(ended[0]).toMatchObject({ reason: "timeout", winnerId: null });
    connection.transport.leave();
  });

  it("does not need joinQueue for a friend match", async () => {
    const connection = await api().joinInvite("K7QX2M");
    const found = listen(connection.transport);
    vi.advanceTimersByTime(300 + LATENCY);
    expect(found).toHaveLength(1);
    // A joinQueue sent anyway does not start a second match.
    connection.transport.send("joinQueue", { mode: "ranked" });
    vi.advanceTimersByTime(5000);
    expect(found).toHaveLength(1);
    connection.transport.leave();
  });

  it("refuses codes that are malformed or expired", async () => {
    const invites = api();
    await expect(invites.joinInvite("no")).rejects.toEqual(new InviteError("invalidCode"));
    await expect(invites.joinInvite(FAKE_EXPIRED_INVITE_CODE)).rejects.toMatchObject({
      reason: "notFound",
    });
  });

  it("cancelling before the friend joins is not a match", async () => {
    const { connection } = await api().createInvite();
    const ended: unknown[] = [];
    connection.transport.onMessage("matchEnd", (message) => ended.push(message));
    connection.transport.leave();
    vi.advanceTimersByTime(10_000);
    expect(ended).toEqual([]);
    expect(connection.transport.status).toBe("closed");
  });
});

describe("invite error text", () => {
  it("is polite for every error", () => {
    expect(inviteErrorText(new InviteError("invalidCode"))).toMatch(
      /doesn't look like an invite code/,
    );
    expect(inviteErrorText(new InviteError("notFound"))).toMatch(/expired/);
    expect(inviteErrorText(new InviteError("unreachable"))).toMatch(/Wi-Fi/);
    expect(inviteErrorText(new Error("socket"))).toMatch(/try again/);
  });
});
