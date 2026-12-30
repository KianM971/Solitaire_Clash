import type { EconomyEvent } from "@solitaire-clash/shared";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RewardRequest } from "../economy/index.ts";
import { createDevEconomy } from "./dev-services.ts";
import { MatchRecorder } from "./match-recorder.ts";
import { type MatchStartRecord, type MatchStore, MemoryMatchStore } from "./services.ts";

let errors: string[];
let warnings: string[];

beforeEach(() => {
  vi.useFakeTimers();
  errors = [];
  warnings = [];
  vi.spyOn(console, "error").mockImplementation((text) => void errors.push(String(text)));
  vi.spyOn(console, "warn").mockImplementation((text) => void warnings.push(String(text)));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const RETRY_MS = 60_000;
const lost = () => Object.assign(new Error("Connection lost"), { isTemporary: true });

/** A recorder for a store in memory. `before` runs before every write, such as "end m1". */
function createRecorder(before: (write: string) => Promise<void> | void = () => {}) {
  const saved = new MemoryMatchStore();
  const calls: string[] = [];
  const forgotten: string[] = [];
  const run = async (write: string, save: () => Promise<void>) => {
    calls.push(write);
    await before(write);
    await save();
  };
  const store: MatchStore = {
    matchStarted: (record) => run(`start ${record.matchId}`, () => saved.matchStarted(record)),
    moveAccepted: (record) => run(`move ${record.seq}`, () => saved.moveAccepted(record)),
    matchEnded: (record) => run(`end ${record.matchId}`, () => saved.matchEnded(record)),
    seriesEnded: (record) => run(`end ${record.seriesId}`, () => saved.seriesEnded(record)),
    forget: (ids) => void forgotten.push(...ids),
  };
  const inner = createDevEconomy();
  const economy = {
    ...inner,
    async grantReward(request: RewardRequest) {
      calls.push(`pay ${request.playerId}`);
      await before(`pay ${request.playerId}`);
      return inner.grantReward(request);
    },
  };
  const paid: [string, EconomyEvent][] = [];
  const recorder = new MatchRecorder({
    services: { store, economy },
    saveRetryMs: RETRY_MS,
    onReward: (playerId, event) => paid.push([playerId, event]),
  });
  return { recorder, saved, calls, forgotten, paid, economy: inner };
}

const start = (matchId: string, series: string | null = null): MatchStartRecord => ({
  matchId,
  mode: "friend",
  format: series === null ? "single" : "bestOf3",
  seriesId: series,
  gameNumber: series === null ? null : 1,
  playerIds: ["anna", "ben"],
  dealId: "deal",
  transform: { swapRedSuits: false, swapBlackSuits: false, swapColors: false },
  startsAt: 0,
  endsAt: null,
});
const move = (matchId: string, seq: number) =>
  ({ matchId, playerId: "anna", seq, move: { type: "draw" }, playedAt: 0 }) as const;
const end = (matchId: string) =>
  ({ matchId, winnerId: "anna", reason: "cleared", endedAt: 1 }) as const;
const seriesEnd = { seriesId: "s", winnerId: "anna", reason: "wins", endedAt: 1 } as const;
const rewards = (matchId: string): RewardRequest[] => [
  { playerId: "anna", reason: "matchPlayed", rewardId: "friend.single.win", matchId },
  { playerId: "ben", reason: "matchPlayed", rewardId: "friend.single.loss", matchId },
];

/** Records a match with two moves. */
function play(recorder: MatchRecorder, matchId = "m1"): Promise<void> {
  recorder.matchStarted(start(matchId));
  recorder.moveAccepted(move(matchId, 0));
  recorder.moveAccepted(move(matchId, 1));
  recorder.matchEnded(end(matchId));
  return recorder.finish(rewards(matchId));
}
const IN_ORDER = ["start m1", "move 0", "move 1", "end m1", "pay anna", "pay ben"];

test("saves everything in order, pays then, and forgets the match last", async () => {
  const { recorder, calls, forgotten, paid } = createRecorder();
  await play(recorder);
  expect(calls).toEqual(IN_ORDER);
  expect(paid.map(([playerId]) => playerId)).toEqual(["anna", "ben"]);
  expect(forgotten).toEqual(["m1"]);
  expect([errors, warnings]).toEqual([[], []]);
});

test("does not pay before the end of the match is saved", async () => {
  let release = () => {};
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { recorder, calls, paid } = createRecorder((write) => {
    if (write === "end m1") return promise;
  });
  const done = play(recorder);
  await vi.advanceTimersByTimeAsync(5_000);
  expect(calls.at(-1)).toBe("end m1");
  expect(paid).toEqual([]);
  release();
  await done;
  expect(paid).toHaveLength(2);
});

test.each(IN_ORDER)("repeats '%s' until the connection is back, and loses nothing", async (at) => {
  let failures = 4;
  const { recorder, saved, calls, paid } = createRecorder((write) => {
    if (write === at && failures-- > 0) throw lost();
  });
  const done = play(recorder);
  await vi.runAllTimersAsync();
  await done;
  expect(calls.filter((write) => write === at)).toHaveLength(5);
  expect([...new Set(calls)]).toEqual(IN_ORDER);
  expect([saved.starts.length, saved.moves.length, saved.ends.length]).toEqual([1, 2, 1]);
  expect(paid.map(([playerId]) => playerId).sort()).toEqual(["anna", "ben"]);
  expect(errors).toEqual([]);
  expect(warnings).toHaveLength(1);
});

test("while the match runs it never gives up, however long the outage is", async () => {
  let isOut = true;
  const { recorder, saved, paid } = createRecorder(() => {
    if (isOut) throw lost();
  });
  recorder.matchStarted(start("m1"));
  recorder.moveAccepted(move("m1", 0));
  await vi.advanceTimersByTimeAsync(5 * RETRY_MS);
  recorder.matchEnded(end("m1"));
  const done = recorder.finish(rewards("m1"));
  isOut = false;
  await vi.runAllTimersAsync();
  await done;
  expect([saved.starts.length, saved.moves.length, saved.ends.length]).toEqual([1, 1, 1]);
  expect(paid).toHaveLength(2);
});

test("after the match it gives up in time, and says who was not paid", async () => {
  const { recorder, calls, forgotten, paid } = createRecorder(() => {
    throw lost();
  });
  const done = play(recorder);
  await vi.advanceTimersByTimeAsync(RETRY_MS + 5_000);
  await done;
  expect(new Set(calls)).toEqual(new Set(["start m1"]));
  expect(paid).toEqual([]);
  expect(forgotten).toEqual(["m1"]);
  expect(errors).toEqual([
    "Could not save match m1",
    expect.stringMatching(/^Did not reward player anna for match m1 \(friend\.single\.win\)/),
    expect.stringMatching(/^Did not reward player ben for match m1 \(friend\.single\.loss\)/),
  ]);
  expect(vi.getTimerCount()).toBe(0);
});

test("rewards are given up in time too", async () => {
  const { recorder, saved, paid } = createRecorder((write) => {
    if (write === "pay ben") throw lost();
  });
  const done = play(recorder);
  await vi.advanceTimersByTimeAsync(RETRY_MS + 5_000);
  await done;
  expect(saved.ends).toHaveLength(1);
  expect(paid.map(([playerId]) => playerId)).toEqual(["anna"]);
  expect(errors).toEqual([
    "Could not reward player ben for match m1 (friend.single.loss), or got no answer. Check the ledger first",
  ]);
});

test("a reward for a deleted account does not leave the player's id in the log", async () => {
  const { recorder, paid } = createRecorder((write) => {
    if (write !== "pay ben") return;
    throw Object.assign(new Error("Gone"), { constraint: "ledger_player_id_profiles_id_fk" });
  });
  await play(recorder);
  expect(paid.map(([playerId]) => playerId)).toEqual(["anna"]);
  expect(errors).toEqual([]);
  expect(warnings).toEqual(["A reward came too late: the player has deleted the account"]);
});

test("a broken rule is not tried again, and only a match that is saved pays", async () => {
  for (const [at, attempts, paidCount] of [
    ["start m1", ["start m1"], 0],
    ["move 0", IN_ORDER, 2],
    ["end m1", IN_ORDER.slice(0, 4), 0],
    ["pay anna", IN_ORDER, 1],
  ] as const) {
    const { recorder, calls, forgotten, paid } = createRecorder((write) => {
      if (write === at) throw new Error("A broken rule");
    });
    errors = [];
    await play(recorder);
    expect(calls).toEqual(attempts);
    expect(paid).toHaveLength(paidCount);
    expect(forgotten).toEqual(["m1"]);
    expect(errors).toHaveLength(paidCount === 0 ? 3 : 1);
  }
});

test("a game of a series that cannot be saved does not stop the others", async () => {
  const { recorder, saved, calls, forgotten, paid } = createRecorder((write) => {
    if (write === "start m1") throw new Error("A broken rule");
  });
  for (const matchId of ["m1", "m2"]) {
    recorder.matchStarted(start(matchId, "s"));
    recorder.matchEnded(end(matchId));
  }
  recorder.seriesEnded(seriesEnd);
  await recorder.finish(rewards("m2"));
  expect(calls).toEqual(["start m1", "start m2", "end m2", "end s", "pay anna", "pay ben"]);
  expect(saved.seriesEnds).toEqual([seriesEnd]);
  expect(paid).toHaveLength(2);
  expect(new Set(forgotten)).toEqual(new Set(["m1", "m2", "s"]));
});

test("a problem with the end of a series does not cost the reward", async () => {
  const { recorder, paid } = createRecorder((write) => {
    if (write === "end s") throw new Error("A broken rule");
  });
  recorder.matchStarted(start("m1", "s"));
  recorder.matchEnded(end("m1"));
  recorder.seriesEnded(seriesEnd);
  await recorder.finish(rewards("m1"));
  expect(paid).toHaveLength(2);
  expect(errors).toEqual(["Could not save the end of series s"]);
});

test("keeps only a limited number of moves in memory, and still saves and pays the match", async () => {
  let isOut = true;
  const { recorder, saved, paid } = createRecorder(() => {
    if (isOut) throw lost();
  });
  recorder.matchStarted(start("m1", "s"));
  await vi.advanceTimersByTimeAsync(10);
  for (let seq = 0; seq < 6_000; seq++) recorder.moveAccepted(move("m1", seq));
  recorder.matchEnded(end("m1"));
  isOut = false;
  await vi.runAllTimersAsync();
  // The next game is saved completely again.
  recorder.matchStarted(start("m2", "s"));
  recorder.moveAccepted(move("m2", 0));
  recorder.matchEnded(end("m2"));
  await recorder.finish(rewards("m2"));
  expect(saved.moves).toHaveLength(5_001);
  expect(saved.moves.slice(0, 5_000).map(({ seq }) => seq)).toEqual([...Array(5_000).keys()]);
  expect(saved.ends.map(({ matchId }) => matchId)).toEqual(["m1", "m2"]);
  expect(paid).toHaveLength(2);
  expect(errors).toEqual([expect.stringContaining("Too many moves are waiting, so match m1")]);
});

test("knows what each player was paid, and only once it is paid", async () => {
  let pay = () => {};
  const answer = new Promise<void>((resolve) => {
    pay = resolve;
  });
  const { recorder, calls, paid } = createRecorder((write) =>
    write === "pay ben" ? answer : undefined,
  );
  recorder.matchStarted(start("m1"));
  recorder.matchEnded(end("m1"));
  const finished = recorder.finish(rewards("m1"));
  await vi.waitFor(() => expect(paid).toHaveLength(1));
  expect(recorder.rewardOf("anna")).toBe(paid[0]?.[1]);
  expect(recorder.rewardOf("ben")).toBeNull();
  pay();
  await finished;
  expect(recorder.rewardOf("ben")).toBe(paid[1]?.[1]);
  expect(paid.map(([playerId]) => playerId)).toEqual(["anna", "ben"]);
  expect(recorder.rewardOf("carl")).toBeNull();
  expect(calls.filter((call) => call.startsWith("pay"))).toHaveLength(2);
});

test("an aborted match has no reward to tell anyone about", async () => {
  const { recorder } = createRecorder();
  recorder.matchStarted(start("m1"));
  await recorder.finish([]);
  expect(recorder.rewardOf("anna")).toBeNull();
});
