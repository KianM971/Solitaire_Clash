/**
 * DEVELOPMENT ONLY: plays a whole friend match against a running game server, as two players over
 * the network, and checks every answer.
 * Usage: node src/dev-check.ts http://192.168.1.20:2567 [single|timeLimit|bestOf3]
 *
 * One player clears the deal long before the time is up, so a time-out is not checked here. A best
 * of 3 ends 2-1 for the host: the host resigns the second game, and the others are played in full.
 *
 * Then both agree on a rematch, which the host leaves after a few moves. Two other players start a
 * match that the host gives up, because that must earn nothing.
 *
 * Without other settings, the players log in as the guests of a test server. For the online server,
 * set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (the public one) and CHECK_POOL_FILE (the pool file that
 * was loaded into its database). The players are then real guests, and are deleted at the end.
 *
 * This is a second opinion on the server. It is written from the contract in /packages/shared and
 * must not use any of the server's own code. It never prints a seed, a deal or a transform.
 */
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { isDeepStrictEqual } from "node:util";
import { Client, type Room } from "@colyseus/sdk";
import {
  ACCOUNT_ROOM,
  type AccountServerMessages,
  type AccountSnapshot,
  addToHistory,
  applyMove,
  type Balances,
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
  type RematchState,
  type RewardGrantedEvent,
  revealCount,
  type Seed,
  type SeriesState,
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
import { signInAsGuest } from "./dev-check-login.ts";
import { findMessageProblem, type ReceivedMessage } from "./dev-check-messages.ts";

const DEV_POOL_FILE = new URL("../../../packages/solver/pools/dev-draw-1.jsonl", import.meta.url);
/** A best of 3 takes longer, mostly because of its breaks. */
const totalLimitMs = (format: MatchFormat) => (format === "bestOf3" ? 120_000 : 60_000);
const ANSWER_LIMIT_MS = 10_000;
/** The formats that this check can play. */
const FORMATS: readonly MatchFormat[] = ["single", "timeLimit", "bestOf3"];
/** The limit for formats without one of their own (CLAUDE.md §16). */
const NORMAL_LIMIT_SECONDS = 600;
/** The break between two games (CLAUDE.md §7). */
const BREAK_MS = 10_000;
/** How long players can ask for a rematch (CLAUDE.md §7). */
const NORMAL_REMATCH_SECONDS = 60;
/** For timers, and because the offset to the server's clock is not exact. */
const TOLERANCE_MS = 1_000;
/** Moves go out in groups, so that several are on their way before the first answer. */
const MOVES_PER_GROUP = 5;
/** Makes at most 50 messages per second. The server allows 100. */
const GROUP_PAUSE_MS = 100;
/** How long to look for a reward that must not come. The others take a few milliseconds. */
const NO_REWARD_MS = 500;
/** The server waits up to 10 seconds until the last match is saved, and then asks Supabase. */
const DELETE_LIMIT_MS = 30_000;
/** Enough moves for a reward after a normal loss (CLAUDE.md §10). */
const MOVES_BEFORE_FORFEIT = 12;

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

/** What a player got during one game, up to `matchFound` for the next one, and what they sent. */
interface GameLog {
  readonly received: ReceivedMessage[];
  /** What was sent for each `seq` that the server should accept. */
  readonly actions: Map<number, Move | "undo">;
}

/** One player with the official client, who plays ahead of the server like the app does. */
class Player {
  readonly name: string;
  readonly client: Client;
  /** One for each game so far. */
  readonly logs: GameLog[] = [{ received: [], actions: new Map() }];
  /** The most actions that were on their way at the same time. */
  mostUnanswered = 0;
  /** What the account room sent, oldest first. */
  readonly accounts: AccountSnapshot[] = [];
  #accountRoom: Room | null = null;
  #isDeleted = false;
  #room: Room | null = null;
  #game: GameHistory<PredictedState> | null = null;
  #unanswered: Unanswered[] = [];
  #undos = 0;
  #problem: Error | null = null;

  constructor(name: string, address: string, token: string) {
    this.name = name;
    this.client = new Client(address);
    this.client.auth.token = token;
  }

  /** The messages of the last game. */
  get received(): ReceivedMessage[] {
    return (this.logs.at(-1) as GameLog).received;
  }

  get actions(): Map<number, Move | "undo"> {
    return (this.logs.at(-1) as GameLog).actions;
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

  /** Opens the account room next to the match, like the app does. */
  async openAccount(): Promise<void> {
    const room = await join(`${this.name} (account)`, this.client.create(ACCOUNT_ROOM));
    this.#accountRoom = room;
    room.reconnection.enabled = false;
    room.onMessage("*", (type, payload) => {
      if (type === "account") this.accounts.push(payload as AccountServerMessages["account"]);
      else if (type === "accountDeleted") this.#isDeleted = true;
      // The reward for a match belongs into the match room.
      else this.#problem ??= new Error(`the ${this.name}'s account room sent ${String(type)}`);
    });
    await this.waitFor("the account", () => this.accounts[0]);
  }

  /** Asks for the balances as they are now. */
  async askForBalances(): Promise<Balances> {
    const skip = this.accounts.length;
    this.#accountRoom?.send("getAccount", {});
    return (await this.waitFor("the account", () => this.accounts[skip])).balances;
  }

  /** The balances before the match. */
  get firstBalances(): Balances {
    const [first] = this.accounts;
    check(first !== undefined, `the ${this.name} has no account yet`);
    return first.balances;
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
  async waitFor<T>(what: string, find: () => T | undefined, limitMs = ANSWER_LIMIT_MS): Promise<T> {
    const giveUpAt = Date.now() + limitMs;
    for (;;) {
      check(!timeIsUp, "the time is up");
      if (this.#problem !== null) throw this.#problem;
      const found = find();
      if (found !== undefined) return found;
      check(
        Date.now() < giveUpAt,
        `the ${this.name} did not get ${what} within ${limitMs / 1000} seconds`,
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

  /**
   * Asks for a fresh snapshot and compares it with this client's own view. In a series it can ask
   * with the ID of an earlier game and must still get this one.
   */
  async compareWithSnapshot(matchId: string, askWith = matchId): Promise<MatchSnapshot> {
    await this.allAnswered();
    const skip = this.messages("reconnect").length;
    this.send("reconnect", { matchId: askWith });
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

  async leaveMatch(): Promise<void> {
    const room = this.#room;
    this.#room = null;
    if (room !== null) await Promise.race([room.leave(), sleep(2_000)]);
  }

  /** Also after a failure, so this looks at nothing else. False if the account may still be there. */
  async deleteAccount(): Promise<boolean> {
    const account = this.#accountRoom;
    if (account === null) return false;
    account.send("deleteAccount", {});
    const giveUpAt = Date.now() + DELETE_LIMIT_MS;
    while (!this.#isDeleted && Date.now() < giveUpAt) await sleep(50);
    return this.#isDeleted;
  }

  async leave(): Promise<void> {
    const account = this.#accountRoom;
    this.#accountRoom = null;
    await this.leaveMatch();
    if (account !== null) await Promise.race([account.leave(), sleep(2_000)]);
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
    const { type, payload } = message;
    const [found] = this.messages("matchFound");
    if (type === "matchFound" && found !== undefined && found.matchId !== payload.matchId) {
      check(this.#unanswered.length === 0, "the next game started before all moves were answered");
      this.logs.push({ received: [], actions: new Map() });
      this.#undos = 0;
    }
    this.received.push(message);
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
  const file = process.env.CHECK_POOL_FILE;
  let text: string;
  try {
    // pnpm starts scripts in the folder of the package. INIT_CWD is where the person typed it.
    text = readFileSync(file ? resolve(process.env.INIT_CWD ?? "", file) : DEV_POOL_FILE, "utf8");
  } catch {
    throw new Error(
      file
        ? "the file in CHECK_POOL_FILE cannot be read"
        : "packages/solver/pools/dev-draw-1.jsonl is missing. Run pnpm server:wifi once",
    );
  }
  return parsePool(text);
}

/** The pool deals that look like this at the start. Almost always there is just one. */
function findDeals(pool: readonly PoolRecord[], start: VisibleState): KnownDeal[] {
  // The swaps change no ranks. Comparing those first is much faster in a large pool.
  const ranksOf = ({ tableau }: VisibleState) =>
    tableau.flatMap(({ faceUp }) => faceUp.map(({ rank }) => rank)).join();
  const similar = pool.filter(
    ({ seed, drawCount }) =>
      ranksOf(toVisibleState(createGame(createDeal(seed), { drawCount }))) === ranksOf(start),
  );
  return similar.flatMap(({ seed, drawCount }) =>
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

/** Both join with an invite. Returns the host's view of the new match. */
async function startMatch(
  host: Player,
  friend: Player,
  format: MatchFormat,
): Promise<MatchSnapshot> {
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
  checkFound(host, friend, forHost, forFriend, format);
  const { series } = forHost;
  if (format === "bestOf3") {
    check(series !== null, "matchFound has no series");
    checkSeries(series, forHost, { gameNumber: 1, wins: [0, 0], winner: null });
    check(series.nextGameAt === null, "a running game has a nextGameAt");
  } else {
    check(series === null, "a match with only one game has a series");
  }
  ok("the friend joined with the code, and both got the same start, rules and times");
  checkTimeLimit(forHost);
  return forHost;
}

/** Checks what every new game has in common, and lets both players start from it. */
function checkFound(
  host: Player,
  friend: Player,
  forHost: MatchSnapshot,
  forFriend: MatchSnapshot,
  format: MatchFormat,
): void {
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
}

interface ExpectedSeries {
  readonly gameNumber: number;
  /** The host's and the friend's. */
  readonly wins: readonly [number, number];
  /** Null while the series is not over. */
  readonly winner: "host" | null;
}

/** `found` is any of the host's snapshots from this series. */
function checkSeries(
  series: SeriesState,
  { you, opponents, series: earlier }: MatchSnapshot,
  { gameNumber, wins, winner }: ExpectedSeries,
): void {
  check(series.seriesId === earlier?.seriesId, "the seriesId changed");
  check(series.gameNumber === gameNumber, `the series is not in game ${gameNumber}`);
  const expected = [you, ...opponents].map(({ playerId }, index) => ({
    playerId,
    wins: wins[index],
  }));
  check(isDeepStrictEqual(series.wins, expected), `the score is not ${wins.join("-")}`);
  const result = winner === null ? null : { winnerId: you.playerId, reason: "wins" };
  check(isDeepStrictEqual(series.result, result), "the result of the series is wrong");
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

/** The host wins by clearing the deal, or loses by resigning. */
async function checkEnd(
  host: Player,
  friend: Player,
  found: MatchSnapshot,
  reason: "cleared" | "forfeit",
): Promise<MatchEndMessage> {
  const hostId = found.you.playerId;
  const friendId = found.opponents[0]?.playerId;
  const end: MatchEndMessage = await host.next("matchEnd");
  check(
    isDeepStrictEqual(end, await friend.next("matchEnd")),
    "the players got a different matchEnd",
  );
  check(end.matchId === found.matchId, "matchEnd is about another match");
  check(end.reason === reason, `the match ended with "${end.reason}" instead of "${reason}"`);
  check(end.winnerId === (reason === "cleared" ? hostId : friendId), "the wrong player won");
  const forfeit = reason === "cleared" ? null : { playerId: hostId, kind: "quit" };
  check(isDeepStrictEqual(end.forfeit, forfeit), "matchEnd has a wrong forfeit");
  check(end.rating === null, "matchEnd has a rating");
  check(end.standings.length === 2, "matchEnd does not have two standings");
  for (const [player, playerId] of [
    [host, hostId],
    [friend, friendId],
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
  const how = reason === "cleared" ? "the host won by clearing the deal" : "the host resigned";
  ok(`both got the same result: ${how}`);
  return end;
}

/** A whole game that the host wins. Returns its deal and result. */
async function playFullGame(
  host: Player,
  friend: Player,
  found: MatchSnapshot,
  pool: readonly PoolRecord[],
): Promise<{ readonly deal: KnownDeal; readonly end: MatchEndMessage }> {
  const { matchId } = found;
  const { deal, playingSince } = await startPlaying(host, friend, found, pool);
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
  return { deal, end: await checkEnd(host, friend, found, "cleared") };
}

/** Waits for the start of a game and finds out which deal of the pool it is. */
async function startPlaying(
  host: Player,
  friend: Player,
  { state, startsAt }: MatchSnapshot,
  pool: readonly PoolRecord[],
): Promise<{ readonly deal: KnownDeal; readonly playingSince: number }> {
  const { offsetMs, roundTripMs } = await host.syncClock();
  await friend.syncClock();
  ok(`clockSync is answered (${roundTripMs} ms there and back)`);

  await checkEarlyMove(host, startsAt - (Date.now() + offsetMs));

  let deals = findDeals(pool, state);
  check(
    deals.length > 0,
    "the server's deal is not in the pool file, so it is not a verified deal. For a test server, " +
      "run this check on the same computer, and restart the server if the file is newer. For the " +
      "online server, set CHECK_POOL_FILE to the file that was loaded",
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
  return { deal, playingSince };
}

/** The rest of a best of 3 after the host won the first game. Returns the deals and the end. */
async function playSeries(
  host: Player,
  friend: Player,
  first: MatchSnapshot,
  firstEnd: MatchEndMessage,
  pool: readonly PoolRecord[],
): Promise<{ readonly deals: KnownDeal[]; readonly end: MatchEndMessage }> {
  checkBreak(firstEnd, first, { gameNumber: 1, wins: [1, 0], winner: null });
  // Too late for the first game, and it must not cost the host the second one.
  host.send("resign", {});
  const second = await nextGame(host, friend, first, firstEnd);
  const { deal: secondDeal } = await startPlaying(host, friend, second, pool);
  await Promise.all(
    [host, friend].map((player) => player.playAll(Array(5).fill({ type: "draw" }))),
  );
  await Promise.all([host.allAnswered(), friend.allAnswered()]);
  host.send("resign", {});
  const secondEnd = await checkEnd(host, friend, second, "forfeit");
  checkBreak(secondEnd, first, { gameNumber: 2, wins: [1, 1], winner: null });

  const token = await friend.drop();
  friend.enter(await join(`${friend.name} (coming back)`, friend.client.reconnect(token)));
  const { series } = await friend.compareWithSnapshot(second.matchId, first.matchId);
  check(
    isDeepStrictEqual(series, secondEnd.series),
    "the snapshot between games is not up to date",
  );
  ok("between two games, the friend came back with the ID of the first game and got the last one");

  const third = await nextGame(host, friend, first, secondEnd);
  await host.compareWithSnapshot(third.matchId, first.matchId);
  const { deal: thirdDeal, end } = await playFullGame(host, friend, third, pool);
  check(end.series !== null, "matchEnd has no series");
  checkSeries(end.series, first, { gameNumber: 3, wins: [2, 1], winner: "host" });
  check(end.series.nextGameAt === null, "another game is due after the series");
  ok("the host won the series 2-1");
  return { deals: [secondDeal, thirdDeal], end };
}

function checkBreak(end: MatchEndMessage, found: MatchSnapshot, expected: ExpectedSeries): void {
  check(end.series !== null, "matchEnd has no series");
  checkSeries(end.series, found, expected);
  const breakMs = (end.series.nextGameAt ?? 0) - end.endedAt;
  check(
    breakMs >= BREAK_MS && breakMs < BREAK_MS + TOLERANCE_MS,
    `the break is not ${BREAK_MS / 1000} seconds long`,
  );
  ok(`the score is ${expected.wins.join("-")}, and the next game is due in 10 seconds`);
}

/** Waits for the next game of a series. Returns the host's view of it. */
async function nextGame(
  host: Player,
  friend: Player,
  first: MatchSnapshot,
  { series: before, matchId }: MatchEndMessage,
): Promise<MatchSnapshot> {
  const { offsetMs } = await host.syncClock();
  const find = (player: Player) =>
    player.waitFor(
      "matchFound for the next game",
      () => player.messages("matchFound").find((found) => found.matchId !== matchId),
      BREAK_MS + ANSWER_LIMIT_MS,
    );
  const [forHost, forFriend] = await Promise.all([find(host), find(friend)]);
  const lateMs = Date.now() + offsetMs - (before?.nextGameAt ?? 0);
  check(Math.abs(lateMs) < TOLERANCE_MS, "the next game did not come when it was due");
  checkFound(host, friend, forHost, forFriend, first.format);
  checkTimeLimit(forHost);
  check(
    isDeepStrictEqual(forHost.you, first.you) &&
      isDeepStrictEqual(forHost.opponents, first.opponents),
    "the next game has other players",
  );
  check(before !== null && forHost.series !== null, "the next game has no series");
  const expected = { ...before, gameNumber: before.gameNumber + 1, nextGameAt: null };
  check(isDeepStrictEqual(forHost.series, expected), "the next game has a wrong score or number");
  ok(`game ${expected.gameNumber} came on time, with the same players and score`);
  return forHost;
}

/** The player's reward for this match, compared with the balances in their account room. */
async function checkReward(
  player: Player,
  matchId: string,
  after: "matchEnd" | "seriesUpdate",
  before: Balances = player.firstBalances,
): Promise<RewardGrantedEvent> {
  const event = await player.next("economyEvent");
  check(
    event.type === "rewardGranted" && event.reason === "matchPlayed" && event.matchId === matchId,
    `the ${player.name}'s economyEvent is not the reward for this match`,
  );
  const types = player.received.map(({ type }) => type);
  check(
    types.includes(after) && types.indexOf("economyEvent") > types.lastIndexOf(after),
    `the ${player.name}'s economyEvent came before ${after}`,
  );
  check(
    event.changes.length > 0 && event.changes.every(({ amount }) => amount > 0),
    `the ${player.name}'s reward does not only add something`,
  );
  const expected: Record<string, number> = { ...before };
  for (const { currency, amount } of event.changes) {
    expected[currency] = (expected[currency] ?? 0) + amount;
  }
  // With the opponent's event, or with another reward as well, these would not fit together.
  check(
    isDeepStrictEqual(event.balances, expected),
    `the ${player.name}'s balances after the reward are wrong`,
  );
  await player.waitFor("the new balances in the account room", () =>
    isDeepStrictEqual(player.accounts.at(-1)?.balances, expected) ? true : undefined,
  );
  return event;
}

/** Nothing may be paid besides the rewards in `paid`, not even after an earlier game. */
async function checkNoOtherRewards(
  players: readonly Player[],
  paid: ReadonlyMap<Player, readonly RewardGrantedEvent[]>,
): Promise<void> {
  await sleep(NO_REWARD_MS);
  for (const player of players) {
    const events = player.logs
      .flatMap(({ received }) => received)
      .filter(({ type }) => type === "economyEvent");
    const expected = paid.get(player) ?? [];
    check(
      events.length === expected.length,
      `the ${player.name} got ${events.length} rewards instead of ${expected.length}`,
    );
    const balances = expected.at(-1)?.balances ?? player.firstBalances;
    check(
      isDeepStrictEqual(await player.askForBalances(), balances),
      `the ${player.name}'s account does not fit the rewards`,
    );
  }
}

/** The host won, and the friend played enough for the smaller reward. Returns both rewards. */
async function checkBothRewards(host: Player, friend: Player, matchId: string) {
  const win = await checkReward(host, matchId, "matchEnd");
  const loss = await checkReward(friend, matchId, "matchEnd");
  check(win.id !== loss.id, "both players got the same economyEvent");
  for (const { currency, amount } of loss.changes) {
    const won = win.changes.find((change) => change.currency === currency)?.amount ?? 0;
    check(amount < won, `a loss does not pay less ${currency} than a win`);
  }
  const paid = new Map([
    [host, [win]],
    [friend, [loss]],
  ]);
  await checkNoOtherRewards([host, friend], paid);
  ok("both got one reward after the result, and their account rooms show it");
  return { win, loss };
}

/** The offer that comes with the result. Nobody has answered it yet. */
async function checkRematchOffer(
  players: readonly Player[],
  { matchId, endedAt }: MatchEndMessage,
): Promise<void> {
  const setting = process.env.REMATCH_WINDOW_SECONDS || NORMAL_REMATCH_SECONDS;
  const windowMs = Math.round(Number(setting) * 1000);
  for (const player of players) {
    const [offer, ...repeated] = [
      await player.next("rematchUpdate"),
      ...player.messages("rematchUpdate"),
    ];
    const { expiresAt, ...rest } = offer;
    check(
      isDeepStrictEqual(rest, { matchId, wantedBy: [], closed: null }),
      `the ${player.name}'s first rematchUpdate is wrong`,
    );
    check(
      Math.abs(expiresAt - endedAt - windowMs) < TOLERANCE_MS,
      `the players do not have ${windowMs / 1000} seconds for a rematch. If the server has another ` +
        "REMATCH_WINDOW_SECONDS, set the same for this check",
    );
    check(
      repeated.every((update) => isDeepStrictEqual(update, offer)),
      `the ${player.name} got different rematchUpdates before anyone answered`,
    );
    const types = player.received.map(({ type }) => type);
    check(
      types[types.indexOf("rematchUpdate") - 1] === "matchEnd",
      `the ${player.name}'s rematchUpdate did not come right after matchEnd`,
    );
  }
}

/** Waits until both know about these answers. */
async function checkRematchState(
  players: readonly Player[],
  matchId: string,
  wantedBy: readonly string[],
  closed: RematchState["closed"],
): Promise<void> {
  for (const player of players) {
    await player.waitFor(`rematchUpdate (${closed ?? `asked by ${wantedBy.length}`})`, () => {
      const { expiresAt: _, ...latest } = player.messages("rematchUpdate").at(-1) ?? {};
      return isDeepStrictEqual(latest, { matchId, wantedBy, closed }) ? true : undefined;
    });
  }
}

/**
 * Both agree to play again, and the host leaves the new match after a few moves. Returns its deal.
 * `rewards` are those of the match before.
 */
async function checkRematch(
  host: Player,
  friend: Player,
  first: MatchSnapshot,
  end: MatchEndMessage,
  rewards: Awaited<ReturnType<typeof checkBothRewards>>,
  pool: readonly PoolRecord[],
): Promise<KnownDeal> {
  const { matchId: oldId } = end;
  const friendId = first.opponents[0]?.playerId as string;
  await checkRematchOffer([host, friend], end);
  host.send("rematch", { matchId: `not ${oldId}`, wanted: false }); // Must do nothing.
  await host.syncClock();
  friend.send("rematch", { matchId: oldId, wanted: true });
  await checkRematchState([host, friend], oldId, [friendId], null);
  ok("the friend asked for a rematch, and both know until when the host can answer");

  host.send("rematch", { matchId: oldId, wanted: true });
  const find = (player: Player) =>
    player.waitFor("matchFound for the rematch", () =>
      player.messages("matchFound").find(({ matchId }) => matchId !== oldId),
    );
  const [found, forFriend] = await Promise.all([find(host), find(friend)]);
  checkFound(host, friend, found, forFriend, first.format);
  checkTimeLimit(found);
  check(
    isDeepStrictEqual(found.you, first.you) && isDeepStrictEqual(found.opponents, first.opponents),
    "the rematch has other players",
  );
  if (first.series === null) check(found.series === null, "the rematch has a series");
  else {
    check(found.series !== null, "the rematch has no series");
    check(found.series.seriesId !== first.series.seriesId, "the rematch has the old seriesId");
    checkSeries(found.series, found, { gameNumber: 1, wins: [0, 0], winner: null });
  }
  await host.compareWithSnapshot(found.matchId, first.matchId);
  ok("the host accepted, and a new match in the same format started from the beginning");

  const { deal } = await startPlaying(host, friend, found, pool);
  await host.playAll(Array(MOVES_BEFORE_FORFEIT).fill({ type: "draw" }));
  await host.allAnswered();
  await host.leaveMatch();
  const { matchId, winnerId, reason } = await friend.next("matchEnd");
  check(
    matchId === found.matchId && winnerId === friendId && reason === "forfeit",
    "leaving the rematch did not lose it",
  );
  await checkRematchState([friend], found.matchId, [], "left");
  const { win, loss } = rewards;
  const secondWin = await checkReward(friend, matchId, "matchEnd", loss.balances);
  const paid = new Map([
    [host, [win]],
    [friend, [loss, secondWin]],
  ]);
  await checkNoOtherRewards([host, friend], paid);
  ok("the host left the rematch: that lost only this match, and the friend was paid for it");
  return deal;
}

/**
 * The host plays enough for a reward and then gives up the match: by resigning ("single"), by
 * leaving ("timeLimit"), or by leaving between two games after winning one ("bestOf3").
 */
async function checkForfeit(
  host: Player,
  friend: Player,
  format: MatchFormat,
  pool: readonly PoolRecord[],
): Promise<void> {
  await Promise.all([host.openAccount(), friend.openAccount()]);
  const found = await startMatch(host, friend, format);
  const { deal } = await startPlaying(host, friend, found, pool);
  await host.playAll(Array(MOVES_BEFORE_FORFEIT).fill({ type: "draw" }));
  await host.allAnswered();

  const friendId = found.opponents[0]?.playerId;
  if (format === "bestOf3") {
    friend.send("resign", {});
    const { series } = await host.next("matchEnd");
    check(series !== null, "matchEnd has no series");
    checkSeries(series, found, { gameNumber: 1, wins: [1, 0], winner: null });
    await host.leaveMatch();
    const { result } = await friend.next("seriesUpdate");
    check(
      isDeepStrictEqual(result, { winnerId: friendId, reason: "forfeit" }),
      "leaving between two games did not lose the series",
    );
  } else {
    if (format === "single") host.send("resign", {});
    else await host.leaveMatch();
    const end = await friend.next("matchEnd");
    check(
      end.winnerId === friendId && end.reason === "forfeit",
      "giving up did not lose the match",
    );
    if (format === "single") await checkRematchOffer([host, friend], end);
  }
  const after = format === "bestOf3" ? "seriesUpdate" : "matchEnd";
  const win = await checkReward(friend, found.matchId, after);
  await checkNoOtherRewards([host, friend], new Map([[friend, [win]]]));
  ok("in another match, the host gave up and got nothing, and the friend got the reward");
  if (format === "single") {
    friend.send("rematch", { matchId: found.matchId, wanted: false });
    await checkRematchState([host, friend], found.matchId, [], "declined");
    ok("the friend declined a rematch, and both know");
  } else {
    await checkRematchState([friend], found.matchId, [], "left");
    ok("there is no rematch, because the host left");
  }
  checkMessages([host, friend], [deal]);
}

async function run(
  address: string,
  format: MatchFormat,
  [host, friend, secondHost, secondFriend]: Players,
  pool: readonly PoolRecord[],
): Promise<void> {
  await checkLoginRequired(address);
  await Promise.all([host.openAccount(), friend.openAccount()]);
  const found = await startMatch(host, friend, format);
  const { deal, end } = await playFullGame(host, friend, found, pool);
  const deals = [deal];
  let last = end;
  if (format === "bestOf3") {
    const rest = await playSeries(host, friend, found, end, pool);
    deals.push(...rest.deals);
    last = rest.end;
  }
  const rewards = await checkBothRewards(host, friend, last.matchId);
  deals.push(await checkRematch(host, friend, found, last, rewards, pool));
  check(new Set(deals.map(({ seed }) => seed)).size === deals.length, "a deal was played twice");
  ok(`all ${deals.length} games had different deals`);
  checkMessages([host, friend], deals);
  await checkForfeit(secondHost, secondFriend, format, pool);
}

/** Host and friend of the first match, and of the second one. */
type Players = readonly [Player, Player, Player, Player];

/** Each message is compared with the deal of its own game, so it cannot be about a later one. */
function checkMessages(players: readonly Player[], deals: readonly KnownDeal[]): void {
  let count = 0;
  for (const { name, logs } of players) {
    check(logs.length === deals.length, `the ${name} did not get ${deals.length} games`);
    const all = JSON.stringify(logs.map(({ received }) => received));
    check(!deals.some(({ seed }) => all.includes(seed)), `a message to the ${name} has a seed`);
    for (const [index, { received, actions }] of logs.entries()) {
      const { game, seed } = deals[index] as KnownDeal;
      const problem = findMessageProblem(received, actions, game, seed);
      check(problem === null, `a message to the ${name} in game ${index + 1}: ${problem}`);
      count += received.length;
    }
  }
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

/** Returns how each new player gets a login token. */
function readLogin(): {
  readonly isOnline: boolean;
  readonly logIn: (name: string) => Promise<string>;
} {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key } = process.env;
  if (!url && !key) {
    // A random name, so that two checks at the same time are different players.
    const logIn = async (name: string) => `guest:check-${name}-${randomBytes(3).toString("hex")}`;
    return { isOnline: false, logIn };
  }
  check(
    !!url && !!key && URL.canParse(url),
    "for the online server, SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are both needed",
  );
  return { isOnline: true, logIn: () => signInAsGuest(url, key) };
}

async function main(): Promise<void> {
  const address = readAddress(process.argv[2]);
  const format = readFormat(process.argv[3]);
  const { isOnline, logIn } = readLogin();
  // First what can be wrong without them, because new guests are limited and would be left behind.
  const pool = readPool();
  await checkHealth(address);
  const create = async (name: string) => new Player(name, address, await logIn(name));
  const players: Players = [
    await create("host"),
    await create("friend"),
    await create("host"),
    await create("friend"),
  ];
  let areDeleted = !isOnline;
  const limitMs = totalLimitMs(format);
  const limit = new AbortController();
  try {
    await Promise.race([
      run(address, format, players, pool),
      sleep(limitMs, undefined, { signal: limit.signal }).then(() => {
        timeIsUp = true;
        throw new Error(`the check took longer than ${limitMs / 1000} seconds`);
      }),
    ]);
    if (isOnline) {
      const deleted = await Promise.all(players.map((player) => player.deleteAccount()));
      areDeleted = true;
      check(!deleted.includes(false), "the server did not delete the accounts of this check");
      ok("the four guests of this check are deleted again");
    }
  } finally {
    limit.abort();
    if (!areDeleted) {
      const deleted = await Promise.all(players.map((player) => player.deleteAccount()));
      const left = deleted.filter((isDeleted) => !isDeleted).length;
      if (left > 0) console.error(`${left} guests of this check could not be deleted.`);
    }
    // After a failure the match may still run, and leaving ends it for the server too.
    await Promise.all(players.map((player) => player.leave()));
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
