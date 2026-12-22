/**
 * DEVELOPMENT ONLY: plays a whole friend match against a running game server, as two players over
 * the network, and checks every answer.
 * Usage: node src/dev-check.ts http://192.168.1.20:2567 [single|timeLimit]
 *
 * One player clears the deal long before the time is up, so a time-out is not checked here.
 *
 * This is a second opinion on the server. It is written from the contract in /packages/shared and
 * must not use any of the server's own code. It never prints a seed, a deal or a transform.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { Client, type Room } from "@colyseus/sdk";
import {
  addToHistory,
  applyMove,
  type BoardShape,
  type ClientMessages,
  createDeal,
  createGame,
  DEAL_TRANSFORMS,
  DECK_SIZE,
  type DealTransform,
  FRIEND_MATCH_ROOM,
  type FriendMatchOptions,
  fillRevealed,
  foundationCount,
  type GameHistory,
  type GameState,
  isCleared,
  MATCH_FORMATS,
  MATCH_RULES,
  type MatchEndMessage,
  type MatchFormat,
  type MatchSnapshot,
  type Move,
  type MoveAcceptedMessage,
  type PredictedState,
  predictMove,
  revealCount,
  type Seed,
  type ServerMessages,
  startHistory,
  toVisibleState,
  transformSuit,
  type UndoAcceptedMessage,
  undoLast,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";
import { createSolver, type PoolRecord, parsePool } from "@solitaire-clash/solver";
import { findMessageProblem, type ReceivedMessage } from "./dev-check-messages.ts";

const POOL_FILE = new URL("../../../packages/solver/pools/dev-draw-1.jsonl", import.meta.url);
const TOTAL_LIMIT_MS = 60_000;
const ANSWER_LIMIT_MS = 10_000;
/** The formats that this check can play. */
const FORMATS: readonly MatchFormat[] = ["single", "timeLimit"];
/** The limit for formats without one of their own (CLAUDE.md §16). */
const NORMAL_LIMIT_SECONDS = 600;
/** Moves go out in groups, so that several are on their way before the first answer. */
const MOVES_PER_GROUP = 5;
/** Makes at most 50 messages per second. The server allows 100. */
const GROUP_PAUSE_MS = 100;

/** Set when the time is up, so that nothing goes on in the background. */
let timeIsUp = false;

function check(condition: boolean, problem: string): asserts condition {
  if (!condition) throw new Error(problem);
}

function ok(text: string): void {
  console.log(`ok   ${text}`);
}

/** An action that the server has not answered yet. */
interface Unanswered {
  readonly seq: number;
  readonly type: "move" | "undo";
  /** What this client expects after the action. */
  readonly after: PredictedState;
  readonly undoCount: number;
  readonly revealCount: number;
}

/** One player with the official client, who plays ahead of the server like the app does. */
class Player {
  readonly name: string;
  readonly client: Client;
  readonly received: ReceivedMessage[] = [];
  /** What was sent for each `seq` that the server should accept. */
  readonly actions = new Map<number, Move | "undo">();
  /** The most actions that were on their way at the same time. */
  mostUnanswered = 0;
  #room: Room | null = null;
  #game: GameHistory<PredictedState> | null = null;
  #unanswered: Unanswered[] = [];
  #undos = 0;
  #problem: Error | null = null;

  constructor(name: string, address: string) {
    this.name = name;
    this.client = new Client(address);
    // A random name, so that two checks at the same time are different players.
    this.client.auth.token = `guest:check-${name}-${randomBytes(3).toString("hex")}`;
  }

  get room(): Room {
    check(this.#room !== null, `the ${this.name} is not in a room`);
    return this.#room;
  }

  get game(): GameHistory<PredictedState> {
    check(this.#game !== null, `the ${this.name} has no game yet`);
    return this.#game;
  }

  get view(): PredictedState {
    return this.game.state;
  }

  /** Call this right after joining, before the first message can arrive. */
  enter(room: Room): void {
    this.#room = room;
    // The SDK would come back by itself, which would hide a lost connection from this check.
    room.reconnection.enabled = false;
    room.onMessage("*", (type, payload) => {
      try {
        this.#receive({ type, payload } as ReceivedMessage);
      } catch (error) {
        this.#problem ??= error as Error;
      }
    });
    room.onLeave((code) => {
      if (this.#room !== room) return;
      this.#problem ??= new Error(`the ${this.name} lost the connection (code ${code})`);
    });
  }

  start(state: VisibleState): void {
    this.#game = startHistory<PredictedState>(state);
  }

  messages<T extends keyof ServerMessages>(type: T): ServerMessages[T][] {
    return this.received
      .filter((message) => message.type === type)
      .map((message) => message.payload as ServerMessages[T]);
  }

  send<T extends keyof ClientMessages>(type: T, payload: ClientMessages[T]): void {
    this.room.send(type, payload);
  }

  /** Waits until `find` returns something, and stops at once if anything went wrong. */
  async waitFor<T>(what: string, find: () => T | undefined): Promise<T> {
    const giveUpAt = Date.now() + ANSWER_LIMIT_MS;
    for (;;) {
      check(!timeIsUp, "the time is up");
      if (this.#problem !== null) throw this.#problem;
      const found = find();
      if (found !== undefined) return found;
      check(
        Date.now() < giveUpAt,
        `the ${this.name} did not get ${what} within ${ANSWER_LIMIT_MS / 1000} seconds`,
      );
      await sleep(5);
    }
  }

  /** Waits for a message of this type that comes after the first `skip` ones. */
  next<T extends keyof ServerMessages>(type: T, skip = 0): Promise<ServerMessages[T]> {
    return this.waitFor(type, () => this.messages(type)[skip]);
  }

  /** Shows the move at once and sends it. Waits only if it needs a card that is still unknown. */
  async play(move: Move): Promise<void> {
    await this.waitFor("the card that the next move needs", () =>
      validateMove(this.view, move) === "pending" ? undefined : true,
    );
    const { view } = this;
    check(validateMove(view, move) === null, `the ${this.name}'s next move is not legal`);
    this.#game = addToHistory(this.game, predictMove(view, move));
    this.#sent("move", view.moveCount, revealCount(view, move));
    this.actions.set(view.moveCount, move);
    this.send("move", { seq: view.moveCount, move });
  }

  async playAll(moves: readonly Move[]): Promise<void> {
    for (const [index, move] of moves.entries()) {
      if (index > 0 && index % MOVES_PER_GROUP === 0) await sleep(GROUP_PAUSE_MS);
      await this.play(move);
    }
  }

  undo(): void {
    const seq = this.view.moveCount;
    const undone = undoLast(this.game);
    check(undone !== null, `the ${this.name} has nothing to undo`);
    this.#game = undone;
    this.#undos++;
    this.#sent("undo", seq, 0);
    this.actions.set(seq, "undo");
    this.send("undo", { seq });
  }

  /** The total that the contract gives for the undos so far. */
  get penaltyMs(): number {
    return this.#undos * MATCH_RULES.friend.undoPenaltyMs;
  }

  async allAnswered(): Promise<void> {
    await this.waitFor("an answer to every move", () =>
      this.#unanswered.length === 0 ? true : undefined,
    );
  }

  /** Also proves that all earlier messages were handled, because answers come in order. */
  async syncClock(): Promise<{ readonly offsetMs: number; readonly roundTripMs: number }> {
    const clientSentAt = Date.now();
    const skip = this.messages("clockSync").length;
    this.send("clockSync", { clientSentAt });
    const answer = await this.next("clockSync", skip);
    check(answer.clientSentAt === clientSentAt, "clockSync does not return clientSentAt");
    check(Number.isFinite(answer.serverTime), "clockSync has no serverTime");
    const roundTripMs = Date.now() - clientSentAt;
    return { offsetMs: answer.serverTime - (clientSentAt + roundTripMs / 2), roundTripMs };
  }

  /** Asks for a fresh snapshot and compares it with this client's own view. */
  async compareWithSnapshot(matchId: string): Promise<MatchSnapshot> {
    await this.allAnswered();
    const skip = this.messages("reconnect").length;
    this.send("reconnect", { matchId });
    const snapshot = await this.next("reconnect", skip);
    check(snapshot.matchId === matchId, `the ${this.name}'s snapshot is of another match`);
    check(
      isDeepStrictEqual(snapshot.state, this.view),
      `the ${this.name}'s view differs from the server's snapshot`,
    );
    check(
      snapshot.undoCount === this.game.past.length && snapshot.penaltyMs === this.penaltyMs,
      `the ${this.name}'s snapshot has a wrong undoCount or penaltyMs`,
    );
    return snapshot;
  }

  /** Loses the connection like a phone without signal. Returns the token to come back with. */
  async drop(): Promise<string> {
    const { room } = this;
    const token = room.reconnectionToken;
    this.#room = null; // So that this lost connection is not a problem.
    await Promise.race([room.leave(false), sleep(2_000)]);
    return token;
  }

  async leave(): Promise<void> {
    const room = this.#room;
    this.#room = null;
    if (room !== null) await Promise.race([room.leave(), sleep(2_000)]);
  }

  #sent(type: Unanswered["type"], seq: number, revealed: number): void {
    const { state, past } = this.game;
    this.#unanswered.push({
      seq,
      type,
      after: state,
      undoCount: past.length,
      revealCount: revealed,
    });
    this.mostUnanswered = Math.max(this.mostUnanswered, this.#unanswered.length);
  }

  #receive(message: ReceivedMessage): void {
    this.received.push(message);
    const { type, payload } = message;
    if (type === "moveAccepted") this.#onMoveAccepted(payload as MoveAcceptedMessage);
    if (type === "undoAccepted") this.#onUndoAccepted(payload as UndoAcceptedMessage);
    if (type === "moveRejected" && this.#unanswered.length > 0) {
      throw new Error(`the server rejected a legal action of the ${this.name}: ${payload.reason}`);
    }
    if (type === "error") {
      throw new Error(`the server sent the ${this.name} the error "${payload.reason}"`);
    }
  }

  #answered(type: Unanswered["type"], seq: number): Unanswered {
    const first = this.#unanswered.shift();
    check(
      first?.type === type && first.seq === seq,
      `the ${this.name} got an answer that does not belong to the oldest open ${type}`,
    );
    return first;
  }

  #onMoveAccepted({ seq, revealed }: MoveAcceptedMessage): void {
    const move = this.#answered("move", seq);
    check(
      revealed.length === move.revealCount,
      `the ${this.name} got a wrong number of revealed cards`,
    );
    const fill = (view: PredictedState) => fillRevealed(view, seq, revealed);
    this.#game = { state: fill(this.game.state), past: this.game.past.map(fill) };
    this.#unanswered = this.#unanswered.map((open) => ({ ...open, after: fill(open.after) }));
  }

  #onUndoAccepted({ seq, state, undoCount }: UndoAcceptedMessage): void {
    const undo = this.#answered("undo", seq);
    check(
      isDeepStrictEqual(state, undo.after) && undoCount === undo.undoCount,
      `the ${this.name}'s view after an undo differs from the server's`,
    );
  }
}

interface KnownDeal {
  readonly seed: Seed;
  readonly transform: DealTransform;
  readonly game: GameState;
}

function readPool(): PoolRecord[] {
  let text: string;
  try {
    text = readFileSync(POOL_FILE, "utf8");
  } catch {
    throw new Error("packages/solver/pools/dev-draw-1.jsonl is missing. Run pnpm server:wifi once");
  }
  return parsePool(text);
}

/** The pool deals that look like this at the start. Almost always there is just one. */
function findDeals(pool: readonly PoolRecord[], start: VisibleState): KnownDeal[] {
  return pool.flatMap(({ seed, drawCount }) =>
    DEAL_TRANSFORMS.map((transform) => ({
      seed,
      transform,
      game: createGame(createDeal(seed, transform), { drawCount }),
    })).filter(({ game }) => isDeepStrictEqual(toVisibleState(game), start)),
  );
}

function playOnDeal(deal: GameState, moves: readonly Move[]): GameState {
  return moves.reduce((state, move) => {
    const result = applyMove(state, move);
    check(result.ok, "the server allowed a draw that the pool deal does not");
    return result.state;
  }, deal);
}

/**
 * A win for the deal. It solves the deal without the suit swaps, because that is what the pool was
 * checked with: with other suits the solver searches in another order and may give up.
 */
function findWin({ seed, transform, game }: KnownDeal): Move[] {
  const solution = createSolver().solve(createGame(createDeal(seed), game.settings));
  check(solution.outcome === "solvable", "the solver found no win for the server's deal");
  return solution.moves.map((move) =>
    move.type === "foundationToTableau"
      ? { ...move, suit: transformSuit(move.suit, transform) }
      : move,
  );
}

function boardOf(view: PredictedState): BoardShape {
  return {
    foundationCount: foundationCount(view),
    faceDownCounts: view.tableau.map((column) => column.faceDownCount),
  };
}

async function checkHealth(address: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${address}/health`, { signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new Error(
      `no answer from ${address}/health. Is the server running, is the address right, and does ` +
        "the firewall allow it?",
    );
  }
  check(response.ok, `${address}/health answered with status ${response.status}`);
  ok(`${address}/health answers`);
}

async function checkLoginRequired(address: string): Promise<void> {
  const client = new Client(address);
  let room: Room;
  try {
    room = await client.create(FRIEND_MATCH_ROOM);
  } catch (error) {
    const { message } = error as Error;
    check(
      message === "unauthorized",
      `joining without a login failed with "${message}" instead of "unauthorized"`,
    );
    ok("joining without a login is refused");
    return;
  }
  await Promise.race([room.leave(), sleep(2_000)]);
  throw new Error("the server let someone in without a login");
}

async function join(who: string, joining: Promise<Room>): Promise<Room> {
  try {
    return await joining;
  } catch (error) {
    throw new Error(`the ${who} could not join: ${(error as Error).message}`);
  }
}

/** Both join with an invite. Returns the two views of the same new match. */
async function startMatch(
  host: Player,
  friend: Player,
  format: MatchFormat,
): Promise<[MatchSnapshot, MatchSnapshot]> {
  const options: FriendMatchOptions = { format };
  host.enter(await join(host.name, host.client.create(FRIEND_MATCH_ROOM, options)));
  const { code, expiresAt } = await host.next("inviteCreated");
  check(typeof code === "string" && code !== "", "inviteCreated has no code");
  check(Number.isFinite(expiresAt), "inviteCreated has no expiresAt");
  ok("the host created a match and got an invite");

  // The friend asks for another format, which must not change anything.
  const other: FriendMatchOptions = { format: format === "single" ? "timeLimit" : "single" };
  friend.enter(await join(friend.name, friend.client.joinById(code, other)));
  const forHost = await host.next("matchFound");
  const forFriend = await friend.next("matchFound");
  const same = ["matchId", "mode", "format", "series", "rules", "state", "startsAt", "endsAt"];
  for (const field of same as (keyof MatchSnapshot)[]) {
    check(
      isDeepStrictEqual(forHost[field], forFriend[field]),
      `the players got a different ${field} in matchFound`,
    );
  }
  check(forHost.mode === "friend", "the match is not a friend match");
  check(
    forHost.format === format,
    `the match has the format "${forHost.format}" instead of "${format}"`,
  );
  check(forHost.series === null, "a match with only one game has a series");
  check(
    isDeepStrictEqual(forHost.rules, MATCH_RULES.friend),
    "the rules are not those of a friend match",
  );
  check(
    forHost.you.playerId !== forFriend.you.playerId &&
      isDeepStrictEqual(forHost.opponents, [forFriend.you]) &&
      isDeepStrictEqual(forFriend.opponents, [forHost.you]),
    "matchFound does not name the right opponent",
  );
  for (const { state, undoCount, penaltyMs, result, progress } of [forHost, forFriend]) {
    check(
      state.moveCount === 0 && undoCount === 0 && penaltyMs === 0 && result === null,
      "the match does not start fresh",
    );
    check(
      progress.length === 1 && progress[0]?.connected === true,
      "matchFound does not show the opponent as connected",
    );
  }
  host.start(forHost.state);
  friend.start(forFriend.state);
  ok("the friend joined with the code, and both got the same start, rules and times");
  checkTimeLimit(forHost);
  return [forHost, forFriend];
}

function checkTimeLimit({ format, startsAt, endsAt }: MatchSnapshot): void {
  const ownLimitMs = MATCH_FORMATS[format].timeLimitMs;
  const setting = process.env.MATCH_TIME_LIMIT_SECONDS || NORMAL_LIMIT_SECONDS;
  const expectedMs = ownLimitMs ?? Math.round(Number(setting) * 1000);
  const actual = endsAt === null ? "no limit" : `${(endsAt - startsAt) / 1000} seconds`;
  const hint = "If the server has another MATCH_TIME_LIMIT_SECONDS, set the same for this check";
  check(
    endsAt !== null && endsAt - startsAt === expectedMs,
    `the match has ${actual} instead of ${expectedMs / 1000} seconds` +
      (ownLimitMs === null ? `. ${hint}` : ""),
  );
  ok(`both got the format "${format}" with a time limit of ${actual}`);
}

/** Nobody may play during the countdown. */
async function checkEarlyMove(host: Player, countdownMs: number): Promise<void> {
  check(countdownMs > 1_000, "the countdown is too short to check a move before the start");
  host.send("move", { seq: 0, move: { type: "draw" } });
  const { reason } = await host.next("moveRejected");
  check(reason === "matchNotRunning", `a move before the start was rejected with "${reason}"`);
  ok("a move before the start is rejected");
}

/** Moves that must do nothing: an illegal one, one sent after it, and one sent twice. */
async function checkIgnoredMoves(friend: Player): Promise<void> {
  await friend.allAnswered();
  const seq = friend.view.moveCount;
  // Recycling needs an empty stock and drawing needs cards in it, so one is always illegal.
  const illegal: Move = { type: friend.view.stockCount > 0 ? "recycle" : "draw" };
  const reason = validateMove(friend.view, illegal);
  const repeated = friend.actions.get(seq - 1);
  check(repeated !== undefined && repeated !== "undo", "the friend's last action must be a move");

  friend.send("move", { seq, move: illegal });
  friend.send("move", { seq: seq + 1, move: { type: "draw" } });
  friend.send("move", { seq: seq - 1, move: repeated });
  const rejection = await friend.next("moveRejected");
  check(
    rejection.seq === seq && rejection.reason === reason,
    `the illegal move was rejected with "${rejection.reason}" instead of "${reason}"`,
  );
  check(
    isDeepStrictEqual(rejection.state, friend.view) &&
      rejection.undoCount === friend.game.past.length &&
      rejection.penaltyMs === friend.penaltyMs,
    "moveRejected does not have the real state",
  );
  await friend.syncClock();
  await friend.allAnswered();
  check(friend.messages("moveRejected").length === 1, "a move with a wrong seq was answered");
  ok(`an illegal move is rejected (${reason}), and moves with a wrong seq are ignored`);
}

/** The friend plays only the start of the winning line. Returns how much of it was played. */
async function playFriend(friend: Player, line: readonly Move[]): Promise<number> {
  const start = boardOf(friend.view);
  let played = 0;
  // Far enough that the host can see a difference.
  while (played < 15 || isDeepStrictEqual(boardOf(friend.view), start)) {
    check(played + MOVES_PER_GROUP < line.length, "the winning line is too short for this check");
    await friend.playAll(line.slice(played, played + MOVES_PER_GROUP));
    played += MOVES_PER_GROUP;
    await sleep(GROUP_PAUSE_MS);
  }
  for (let count = 0; count < 3; count++) friend.undo();
  await friend.playAll(line.slice(played - 3, played));
  await friend.allAnswered();
  ok(`the friend played ${played} moves and undid 3 of them on the way`);
  await checkIgnoredMoves(friend);
  return played;
}

/** The latest news about the opponent. */
function latestProgress(player: Player) {
  return player.messages("opponentProgress").at(-1);
}

async function checkProgress(watcher: Player, opponent: Player, playedMs: number): Promise<void> {
  const board = boardOf(opponent.view);
  await watcher.waitFor("the opponent's current progress", () =>
    isDeepStrictEqual(latestProgress(watcher)?.board, board) ? true : undefined,
  );
  const messages = watcher.messages("opponentProgress").length;
  // More would show single moves. The first and last second can have one more each.
  check(messages <= playedMs / 1000 + 2, "opponentProgress comes more often than once a second");
}

async function checkReconnect(friend: Player, host: Player, matchId: string): Promise<void> {
  await friend.compareWithSnapshot(matchId);
  const token = await friend.drop();
  const { offsetMs } = await host.syncClock();
  const lost = await host.waitFor("connected: false for the friend", () => {
    const latest = latestProgress(host);
    return latest?.connected === false ? latest : undefined;
  });
  check(
    lost.graceEndsAt !== null && lost.graceEndsAt > Date.now() + offsetMs,
    "graceEndsAt is not in the future",
  );
  ok("the friend lost the connection, and the host sees until when they can come back");

  friend.enter(await join(`${friend.name} (coming back)`, friend.client.reconnect(token)));
  await friend.compareWithSnapshot(matchId);
  await host.waitFor("connected: true for the friend", () => {
    const latest = latestProgress(host);
    return latest?.connected === true && latest.graceEndsAt === null ? true : undefined;
  });
  ok("the friend is back with the same game, and the host sees it");
}

async function checkEnd(host: Player, friend: Player, found: MatchSnapshot): Promise<void> {
  const end: MatchEndMessage = await host.next("matchEnd");
  check(
    isDeepStrictEqual(end, await friend.next("matchEnd")),
    "the players got a different matchEnd",
  );
  check(end.matchId === found.matchId, "matchEnd is about another match");
  check(end.reason === "cleared", `the match ended with "${end.reason}" instead of "cleared"`);
  check(end.winnerId === found.you.playerId, "the host cleared the deal but is not the winner");
  check(end.forfeit === null && end.rating === null, "matchEnd has a forfeit or a rating");
  check(end.standings.length === 2, "matchEnd does not have two standings");
  for (const [player, playerId] of [
    [host, found.you.playerId],
    [friend, found.opponents[0]?.playerId],
  ] as const) {
    const standing = end.standings.find((entry) => entry.playerId === playerId);
    const count = foundationCount(player.view);
    check(
      standing?.foundationCount === count &&
        (standing.foundationCountSince === null) === (count === 0) &&
        standing.moveCount === player.view.moveCount &&
        standing.penaltyMs === player.penaltyMs,
      `the standing of the ${player.name} is wrong`,
    );
  }
  for (const player of [host, friend]) {
    const { result } = await player.compareWithSnapshot(found.matchId);
    check(isDeepStrictEqual(result, end), "the snapshot after the match has another result");
    check(player.messages("matchEnd").length === 1, "matchEnd came more than once");
  }
  ok("both got the same result: the host won by clearing the deal");
}

async function run(
  address: string,
  format: MatchFormat,
  host: Player,
  friend: Player,
): Promise<void> {
  const pool = readPool();
  await checkHealth(address);
  await checkLoginRequired(address);
  const [found] = await startMatch(host, friend, format);
  const { matchId, startsAt } = found;

  const { offsetMs, roundTripMs } = await host.syncClock();
  await friend.syncClock();
  ok(`clockSync is answered (${roundTripMs} ms there and back)`);

  await checkEarlyMove(host, startsAt - (Date.now() + offsetMs));

  let deals = findDeals(pool, found.state);
  check(
    deals.length > 0,
    "the server's deal is not in packages/solver/pools/dev-draw-1.jsonl, so it is not a verified " +
      "deal. Run this check on the server's computer, and restart the server if the file is newer",
  );
  ok("the deal is one of the verified deals from the pool");

  // A little extra, because the offset is only as exact as the round trip.
  await sleep(Math.max(startsAt - (Date.now() + offsetMs), 0) + roundTripMs + 50);
  const playingSince = Date.now();

  // A suit swap cannot be seen if none of those suits is face up. Drawing cards then tells, and
  // undoing the draws leads back to the start.
  const draws: Move[] = [];
  while (deals.length > 1) {
    draws.push({ type: "draw" });
    await host.play({ type: "draw" });
    await host.allAnswered();
    deals = deals.filter(({ game }) =>
      isDeepStrictEqual(toVisibleState(playOnDeal(game, draws)), host.view),
    );
  }
  for (const _ of draws) host.undo();
  await host.allAnswered();
  const [deal] = deals;
  check(deal !== undefined, "the server's deal is not the one from the pool after all");
  const line = findWin(deal);

  // The host stops one move before the win, so that the match still runs for the next steps.
  const [friendPlayed] = await Promise.all([
    playFriend(friend, line),
    host.playAll(line.slice(0, -1)),
  ]);
  await host.compareWithSnapshot(matchId);
  ok(
    `the host played ${line.length - 1} moves, up to ${host.mostUnanswered} of them ahead of the ` +
      "server, and has the same game as the server",
  );

  await checkProgress(friend, host, Date.now() - playingSince);
  await checkProgress(host, friend, Date.now() - playingSince);
  ok("both see the other's progress, at most about once a second");

  await checkReconnect(friend, host, matchId);
  await friend.playAll(line.slice(friendPlayed, friendPlayed + 2));
  friend.undo();
  await friend.allAnswered();
  ok("the friend can play on and undo after coming back");

  await host.playAll(line.slice(-1));
  await host.allAnswered();
  check(
    isCleared(host.view) && foundationCount(host.view) === DECK_SIZE,
    "the host's last move did not clear the deal",
  );
  await checkEnd(host, friend, found);

  for (const player of [host, friend]) {
    const problem = findMessageProblem(player.received, player.actions, deal.game, deal.seed);
    check(problem === null, `a message to the ${player.name}: ${problem}`);
  }
  const count = host.received.length + friend.received.length;
  ok(`none of the ${count} messages gave away the seed or a hidden card`);
}

function readAddress(text: string | undefined): string {
  const usage = "Usage: pnpm server:check http://<address of the server>:2567 [format]";
  check(text !== undefined && /^https?:\/\//.test(text) && URL.canParse(text), usage);
  return text.replace(/\/+$/, "");
}

function readFormat(text = "single"): MatchFormat {
  const format = FORMATS.find((known) => known === text);
  check(
    format !== undefined,
    `this check cannot play the format "${text}". Use one of these: ${FORMATS.join(", ")}`,
  );
  return format;
}

async function main(): Promise<void> {
  const address = readAddress(process.argv[2]);
  const format = readFormat(process.argv[3]);
  const host = new Player("host", address);
  const friend = new Player("friend", address);
  const limit = new AbortController();
  try {
    await Promise.race([
      run(address, format, host, friend),
      sleep(TOTAL_LIMIT_MS, undefined, { signal: limit.signal }).then(() => {
        timeIsUp = true;
        throw new Error(`the check took longer than ${TOTAL_LIMIT_MS / 1000} seconds`);
      }),
    ]);
  } finally {
    limit.abort();
    // After a failure the match may still run, and leaving ends it for the server too.
    await Promise.all([host.leave(), friend.leave()]);
  }
}

try {
  await main();
  console.log("All checks passed.");
  process.exit(0);
} catch (error) {
  console.error(`FAILED: ${(error as Error).message}`);
  process.exit(1);
}
