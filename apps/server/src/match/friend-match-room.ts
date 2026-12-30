import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { type Client, CloseCode, ErrorCode, logger, Room, ServerError } from "@colyseus/core";
import {
  createDeal,
  DEAL_TRANSFORMS,
  type DealTransform,
  type ErrorReason,
  type MatchFormat,
  type PlayerInfo,
  type RematchState,
  type ServerMessages,
} from "@solitaire-clash/shared";
import type { RewardRequest } from "../economy/index.ts";
import { type MatchConfig, timeLimitFor } from "./config.ts";
import type { Match, PlayResult, UndoResult } from "./match.ts";
import { Rematch } from "./rematch.ts";
import { findRewards } from "./rewards.ts";
import { Series } from "./series.ts";
import type { Deal, MatchServices, MoveRecord, PlayerIdentity } from "./services.ts";

/** What a host can choose. */
const PLAYABLE_FORMATS: readonly MatchFormat[] = ["single", "timeLimit", "bestOf3"];

interface Player {
  readonly sessionId: string;
  readonly info: PlayerInfo;
  /** The player who created the match and shares the invite. */
  readonly isHost: boolean;
  connected: boolean;
  /** Quit after the first game started, or did not come back in time. This is final. */
  hasLeft: boolean;
  /** Runs while this player has moves that the opponent has not been told about. */
  progressTimer: NodeJS.Timeout | undefined;
}

/**
 * The room for a 1v1 between friends. One player creates it, and the room ID is the secret invite
 * code for the other. It stays open for all games of the format, and for rematches.
 *
 * The room has no synchronized state: everything goes through the messages in /packages/shared.
 * Colyseus answers a `room.request()` with the handler's return value, so handlers return nothing.
 */
export function createFriendMatchRoom(services: MatchServices, config: MatchConfig) {
  return class FriendMatchRoom extends Room {
    readonly #players = new Map<string, Player>();
    #format: MatchFormat = "single";
    /** Null until the first game starts. A rematch is a new series. */
    #series: Series | null = null;
    /** Null while a match runs, and after one that allows no rematch. */
    #rematch: Rematch | null = null;
    /** Every game in this room so far. */
    readonly #matchIds = new Set<unknown>();
    /**
     * The first game starts as soon as both players are there, the others after a break, and a
     * rematch once both want it.
     */
    #gameDue = true;
    /** Whether the players got the result of the last game. */
    #resultSent = false;
    /** The deal for the game that is due. */
    #deal: Deal | null = null;
    /** Also from earlier matches in this room, because no deal may come twice. */
    readonly #usedDealIds: string[] = [];
    #takingDeal = false;
    #closing = false;
    /**
     * Waiting, playing, a break, the time for a rematch and the end have one deadline each. Only one
     * applies at a time.
     */
    #deadline: NodeJS.Timeout | undefined;
    #inviteEndsAt = 0;
    #writes: Promise<void> = Promise.resolve();
    /** For all matches in this room. Never rejects. */
    #rewards: Promise<unknown> = Promise.resolve();

    static override async onAuth(token: string | undefined): Promise<PlayerIdentity> {
      let identity: PlayerIdentity | null = null;
      try {
        if (token !== undefined) identity = await services.authenticate(token);
      } catch (error) {
        logger.error("Login check failed", error);
      }
      if (identity === null) throw refusal(ErrorCode.AUTH_FAILED, "unauthorized");
      return identity;
    }

    /**
     * `options` come from the host and are untrusted: they can be anything. Only the format is
     * read, and nothing else about a match is up to a client. The friend's options are never read.
     */
    override onCreate(options: unknown): void {
      this.#format = readFormat(options);
      this.roomId = randomBytes(16).toString("base64url");
      this.maxClients = 2;
      this.maxMessagesPerSecond = config.maxMessagesPerSecond;
      // Found only by its ID, never by `join` or `joinOrCreate`.
      void this.setPrivate();

      this.onMessage("move", (client, payload: unknown) => {
        if (this.#isForThisMatch(payload)) this.#onMove(client, payload);
      });
      this.onMessage("undo", (client, payload: unknown) => {
        if (this.#isForThisMatch(payload)) this.#onUndo(client, payload);
      });
      this.onMessage("resign", (client, payload: unknown) => {
        const player = this.#players.get(client.sessionId);
        if (player === undefined || !this.#isForThisMatch(payload)) return;
        // Only the running game: `Series.leave` would lose the whole series.
        this.#match?.forfeit(player.info.playerId, "quit", Date.now());
        this.#finishIfDecided();
      });
      this.onMessage("rematch", (client, payload: unknown) => {
        const player = this.#players.get(client.sessionId);
        if (player === undefined) return;
        if (this.#rematch?.answer(player.info.playerId, payload, Date.now())) {
          this.#onRematchChange();
        }
      });
      this.onMessage("clockSync", (client, payload: unknown) => {
        const clientSentAt = field(payload, "clientSentAt");
        if (typeof clientSentAt !== "number" || !Number.isFinite(clientSentAt)) return;
        this.#send(client.sessionId, "clockSync", { clientSentAt, serverTime: Date.now() });
      });
      this.onMessage("reconnect", (client, payload: unknown) => {
        // A player who was away during a change of games only knows the ID of an earlier one.
        if (!this.#matchIds.has(field(payload, "matchId"))) return;
        this.#sendSnapshot(client.sessionId, "reconnect");
      });
      // Anything else is ignored. Without this, Colyseus would disconnect the client.
      this.onMessage("*", () => {});

      this.#inviteEndsAt = Date.now() + config.inviteLifetimeMs;
      this.#setDeadline(config.inviteLifetimeMs, () =>
        this.#fail("inviteExpired", CloseCode.CONSENTED),
      );
    }

    override onJoin(client: Client): void {
      const identity = client.auth as PlayerIdentity | undefined;
      if (identity === undefined) throw refusal(ErrorCode.AUTH_FAILED, "unauthorized");
      const players = [...this.#players.values()];
      if (this.#series !== null || players.length >= 2) {
        throw refusal(ErrorCode.MATCHMAKE_INVALID_ROOM_ID, "matchFull");
      }
      if (players.some(({ info }) => info.playerId === identity.playerId)) {
        throw refusal(ErrorCode.APPLICATION_ERROR, "alreadyInMatch");
      }
      this.#players.set(client.sessionId, {
        sessionId: client.sessionId,
        info: {
          playerId: identity.playerId,
          displayName: identity.displayName,
          title: identity.title,
          rating: null, // Friend matches are unrated.
          isGhost: false,
        },
        isHost: players.length === 0,
        connected: true,
        hasLeft: false,
        progressTimer: undefined,
      });
      if (players.length === 0) this.#sendInvite(client.sessionId);
      void this.#startWhenReady();
    }

    /** The connection was lost. Keeps the seat, then Colyseus calls onReconnect or onLeave. */
    override onDrop(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined || this.#closing) return;
      // Sharing the invite usually means leaving the app, so a waiting host gets longer.
      const holdMs =
        this.#match === null && player.isHost
          ? Math.max(this.#inviteEndsAt - Date.now(), 0)
          : config.reconnectGraceMs;
      player.connected = false;
      this.#match?.disconnected(player.info.playerId, Date.now() + holdMs);
      this.#sendProgress(player);
      // Rejects if the player does not come back. Colyseus then calls onLeave by itself.
      this.allowReconnection(client, holdMs / 1000).catch(() => {});
      this.#announceWait();
    }

    override onReconnect(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined) return;
      player.connected = true;
      this.#match?.reconnected(player.info.playerId);
      this.#sendProgress(player);
      if (this.#match === null && player.isHost) this.#sendInvite(player.sessionId);
      if (this.#gameDue) {
        this.#announceWait(); // The other player may still be away, but not for as long.
        void this.#startWhenReady();
      }
      if (this.#match?.moveCount(player.info.playerId) === 0) {
        // `matchFound` may have been lost, and without it the client cannot send `reconnect`.
        this.#sendSnapshot(player.sessionId, "matchFound");
      }
    }

    /** The player quit, or did not come back in time. */
    override onLeave(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined || this.#closing) return;
      if (this.#series !== null) {
        player.hasLeft = true;
        const kind = player.connected ? "quit" : "disconnect";
        // Once the series has a result, this changes nothing about it.
        this.#endSeries((series) => series.leave(player.info.playerId, kind, Date.now()));
        this.#closeRematch("left");
        return;
      }
      this.#players.delete(player.sessionId);
      if (player.isHost) this.#close();
    }

    /** The server is restarting. That is nobody's fault, so the match ends without a result. */
    override onBeforeShutdown(): void {
      this.#closing = true;
      this.#endSeries((series) => series.abort(Date.now()));
      this.#closeRematch("expired");
      super.onBeforeShutdown();
    }

    override async onDispose(): Promise<void> {
      clearTimeout(this.#deadline);
      for (const player of this.#players.values()) clearTimeout(player.progressTimer);
      await Promise.all([this.#writes, this.#waitForRewards()]);
    }

    /** The running game, or the last one between games. Null until the first one starts. */
    get #match(): Match | null {
      return this.#series?.match ?? null;
    }

    async #startWhenReady(): Promise<void> {
      if (this.#takingDeal || !this.#isReady()) return;
      this.#takingDeal = true;
      try {
        this.#deal ??= await this.#takeUnusedDeal();
      } catch (error) {
        if (!this.#gameDue) return; // Someone left in the meantime, so no deal is needed.
        logger.error("No deal available", error);
        if (this.#rematch !== null) {
          // The match before it is over and stays as it is. Only the rematch cannot take place, and
          // the contract has no other reason for that.
          this.#closeRematch("expired");
          return;
        }
        // A series must never repeat a deal, so without a new one it cannot go on. It then counts
        // for nobody.
        this.#endSeries((series) => series.abort(Date.now()));
        this.#fail("internal");
        return;
      } finally {
        this.#takingDeal = false;
      }
      // Someone may have left while the deal was loading. If so, the next player starts the match.
      if (this.#isReady()) this.#start(this.#deal);
    }

    async #takeUnusedDeal(): Promise<Deal> {
      const deal = await withLimit(services.deals.take(this.#usedDealIds), config.dealWaitMs);
      if (this.#usedDealIds.includes(deal.dealId)) throw new Error("Got a deal that was used");
      return deal;
    }

    #isReady(): boolean {
      const players = [...this.#players.values()];
      return (
        this.#gameDue &&
        !this.#closing &&
        players.length === 2 &&
        players.every(({ connected }) => connected)
      );
    }

    #start({ dealId, seed }: Deal): void {
      // Nobody else may join from now on, even after a player leaves.
      void this.lock();
      const transform = DEAL_TRANSFORMS[randomInt(DEAL_TRANSFORMS.length)] as DealTransform;
      const [host, friend] = [...this.#players.values()] as [Player, Player];
      const startsAt = Date.now() + config.startDelayMs;
      const timeLimitMs = timeLimitFor(this.#format, config);
      const endsAt = timeLimitMs === null ? null : startsAt + timeLimitMs;
      const game = { matchId: randomUUID(), deck: createDeal(seed, transform), startsAt, endsAt };
      if (this.#series === null || this.#rematch !== null) {
        const options = {
          seriesId: randomUUID(),
          mode: "friend",
          format: this.#format,
          players: [host.info, friend.info],
          breakMs: config.seriesBreakMs,
        } as const;
        this.#series = new Series(options, game);
      } else {
        this.#series.startGame(game);
      }
      const { match, state } = this.#series;
      this.#rematch = null;
      this.#matchIds.add(match.matchId);
      this.#gameDue = false;
      this.#resultSent = false;
      this.#deal = null;
      this.#usedDealIds.push(dealId);

      clearTimeout(this.#deadline);
      this.#scheduleDecision();
      this.#record(() =>
        services.store.matchStarted({
          matchId: match.matchId,
          mode: match.mode,
          format: match.format,
          seriesId: state?.seriesId ?? null,
          gameNumber: state?.gameNumber ?? null,
          playerIds: [host.info.playerId, friend.info.playerId],
          dealId,
          transform,
          startsAt,
          endsAt,
        }),
      );
      for (const sessionId of this.#players.keys()) this.#sendSnapshot(sessionId, "matchFound");
    }

    /** False for a late message from an earlier game. Older apps do not name the match. */
    #isForThisMatch(payload: unknown): boolean {
      const matchId = field(payload, "matchId");
      return matchId === undefined || matchId === this.#match?.matchId;
    }

    #onMove(client: Client, payload: unknown): void {
      const player = this.#players.get(client.sessionId);
      const match = this.#match;
      if (player === undefined || match === null) return;

      const now = Date.now();
      const played = match.play(player.info.playerId, payload, now);
      if (played.type === "accepted") {
        this.#send(player.sessionId, "moveAccepted", played.message);
      }
      this.#afterAction(player, played, played.type === "accepted" ? played.move : null, now);
    }

    #onUndo(client: Client, payload: unknown): void {
      const player = this.#players.get(client.sessionId);
      const match = this.#match;
      if (player === undefined || match === null) return;

      const now = Date.now();
      const undone = match.undo(player.info.playerId, payload, now);
      if (undone.type === "accepted") {
        this.#send(player.sessionId, "undoAccepted", undone.message);
      }
      this.#afterAction(player, undone, { type: "undo" }, now);
    }

    /** What happens after a move and after an undo. */
    #afterAction(
      player: Player,
      result: PlayResult | UndoResult,
      move: MoveRecord["move"] | null,
      now: number,
    ): void {
      if (result.type === "rejected") {
        this.#send(player.sessionId, "moveRejected", result.message);
      }
      if (result.type === "accepted" && move !== null && this.#match !== null) {
        const { matchId } = this.#match;
        const { playerId } = player.info;
        const record = { matchId, playerId, seq: result.message.seq, move, playedAt: now };
        this.#record(() => services.store.moveAccepted(record));
        // Once a player has cleared the deal, the opponent must know at once how long is left.
        if (this.#match.progress(playerId).clearedAt === null) this.#publishSoon(player);
        else if (this.#match.result === null && this.#match.publishBoard(playerId)) {
          this.#sendProgress(player);
        }
        this.#scheduleDecision();
      }
      this.#finishIfDecided();
    }

    /** Sets the deadline for the moment when the match is decided without another move. */
    #scheduleDecision(): void {
      const match = this.#match;
      const decidesAt = match?.decidesAt() ?? null;
      if (match === null || match.result !== null || decidesAt === null) return;
      this.#setDeadline(Math.max(decidesAt - Date.now(), 0), () => {
        match.settle(Date.now());
        this.#finishIfDecided();
        this.#scheduleDecision(); // The timer can fire a little early.
      });
    }

    /** Collects a player's moves for a moment, so the opponent cannot tell them apart. */
    #publishSoon(player: Player): void {
      player.progressTimer ??= setTimeout(() => {
        player.progressTimer = undefined;
        if (this.#match?.publishBoard(player.info.playerId)) this.#sendProgress(player);
      }, config.progressIntervalMs);
    }

    /** Ends the running game once, as soon as it has a result. */
    #finishIfDecided(): void {
      const series = this.#series;
      const match = this.#match;
      if (series === null || !match?.result || this.#resultSent) return;
      this.#resultSent = true;
      series.countGame(Date.now());
      const { winnerId, reason, endedAt } = match.result;
      if (reason !== "aborted") {
        const record = { matchId: match.matchId, winnerId, reason, endedAt };
        this.#record(() => services.store.matchEnded(record));
      }
      const message = series.endMessage();
      for (const player of this.#players.values()) {
        clearTimeout(player.progressTimer);
        player.progressTimer = undefined; // The next game needs a new one.
        // The match is over, so there is nothing left to hide about how far each player got.
        if (match.publishBoard(player.info.playerId)) this.#sendProgress(player);
      }
      for (const sessionId of this.#players.keys()) {
        if (message !== null) this.#send(sessionId, "matchEnd", message);
      }
      if (series.result !== null) this.#finishSeries();
      else {
        this.#setDeadline(config.seriesBreakMs, () => {
          this.#gameDue = true;
          this.#announceWait();
          void this.#startWhenReady();
        });
      }
    }

    /** Ends the series early, in the running game or between two games. */
    #endSeries(end: (series: Series) => void): void {
      const series = this.#series;
      if (series === null) return;
      const wasBetweenGames = series.isBetweenGames;
      end(series);
      this.#finishIfDecided();
      if (wasBetweenGames) {
        this.#gameDue = false;
        this.#sendSeriesUpdate();
        this.#finishSeries();
      }
    }

    /** Happens once for each series, after the players got the result. */
    #finishSeries(): void {
      if (this.#series?.allowsRematch) this.#openRematch(this.#series.match.matchId);
      else this.#closeLater();
      const finished = this.#series?.finished ?? null;
      if (finished === null) return;
      const rewards = findRewards(finished, config.minMovesWithoutWin);
      // Side by side, so that a problem with one reward does not affect the other.
      // Those of an earlier match may still be on their way.
      this.#rewards = Promise.all([
        this.#rewards,
        ...rewards.map((reward) => this.#payReward(reward)),
      ]);
    }

    #openRematch(matchId: string): void {
      const [host, friend] = [...this.#players.values()] as [Player, Player];
      this.#rematch = new Rematch({
        matchId,
        playerIds: [host.info.playerId, friend.info.playerId],
        expiresAt: Date.now() + config.rematchWindowMs,
      });
      // Whoever ended the match by leaving is not there to answer.
      if (host.hasLeft || friend.hasLeft) this.#rematch.close("left");
      this.#onRematchChange();
    }

    #closeRematch(reason: NonNullable<RematchState["closed"]>): void {
      if (this.#rematch?.close(reason)) this.#onRematchChange();
    }

    /** Tells the players, and does what follows from it. */
    #onRematchChange(): void {
      const rematch = this.#rematch;
      if (rematch === null) return;
      const { closed, expiresAt } = rematch.state;
      this.#gameDue = rematch.isAgreed;
      if (closed !== null) this.#closeLater();
      // From now on only a disconnected player's grace period counts. Then `onReconnect` starts the
      // match, or `onLeave` closes the rematch.
      else if (rematch.isAgreed) clearTimeout(this.#deadline);
      else this.#setDeadline(expiresAt - Date.now(), () => this.#closeRematch("expired"));
      for (const sessionId of this.#players.keys()) this.#sendRematch(sessionId);
      void this.#startWhenReady();
    }

    #sendRematch(sessionId: string): void {
      if (this.#rematch !== null) this.#send(sessionId, "rematchUpdate", this.#rematch.state);
    }

    /** The match never waits for this. Only a closed room does, for a moment. */
    async #payReward(request: RewardRequest): Promise<void> {
      const { playerId, matchId } = request;
      try {
        const { event } = await services.economy.grantReward(request);
        const player = [...this.#players.values()].find(({ info }) => info.playerId === playerId);
        if (player !== undefined) this.#send(player.sessionId, "economyEvent", event);
      } catch (error) {
        logger.error(`Could not reward player ${playerId} for match ${matchId}`, error);
      }
    }

    async #waitForRewards(): Promise<void> {
      try {
        await withLimit(this.#rewards, config.rewardWaitMs);
      } catch {
        const matchIds = [...this.#matchIds].join(", ");
        logger.error(`Stopped waiting for the rewards of a room with these matches: ${matchIds}`);
      }
    }

    /** Tells the players if the next game is due but has to wait for someone. */
    #announceWait(): void {
      if (this.#gameDue && this.#series?.waitForPlayers()) this.#sendSeriesUpdate();
    }

    #sendSeriesUpdate(): void {
      const state = this.#series?.state ?? null;
      if (state === null) return;
      for (const sessionId of this.#players.keys()) this.#send(sessionId, "seriesUpdate", state);
    }

    #sendSnapshot(sessionId: string, type: "matchFound" | "reconnect"): void {
      const player = this.#players.get(sessionId);
      if (player === undefined || this.#series === null) return;
      this.#send(sessionId, type, this.#series.snapshot(player.info.playerId));
      this.#sendRematch(sessionId);
    }

    #sendInvite(sessionId: string): void {
      this.#send(sessionId, "inviteCreated", { code: this.roomId, expiresAt: this.#inviteEndsAt });
    }

    /** Tells the opponent about this player's progress. */
    #sendProgress(player: Player): void {
      if (this.#match === null) return;
      const progress = this.#match.progress(player.info.playerId);
      for (const sessionId of this.#players.keys()) {
        if (sessionId !== player.sessionId) this.#send(sessionId, "opponentProgress", progress);
      }
    }

    /** The only way messages leave this room. Does nothing while the player is disconnected. */
    #send<T extends keyof ServerMessages>(
      sessionId: string,
      type: T,
      message: ServerMessages[T],
    ): void {
      this.clients.get(sessionId)?.send(type, message);
    }

    /** Writes one at a time and in order. The match goes on if a write fails. */
    #record(write: () => Promise<void>): void {
      const matchId = this.#match?.matchId; // By the time it fails, the next game may be running.
      this.#writes = this.#writes.then(write).catch((error: unknown) => {
        logger.error(`Could not save match ${matchId}`, error);
      });
    }

    #setDeadline(delayMs: number, onDeadline: () => void): void {
      clearTimeout(this.#deadline);
      this.#deadline = setTimeout(onDeadline, delayMs);
    }

    /** Closes the room because of a problem, and tells the players which one. */
    #fail(reason: ErrorReason, code: number = CloseCode.WITH_ERROR): void {
      for (const sessionId of this.#players.keys()) {
        this.#send(sessionId, "error", { reason, fatal: true });
      }
      this.#close(code);
    }

    /** Stays open a little, so a player who is disconnected right now can still see the result. */
    #closeLater(): void {
      this.#setDeadline(config.reconnectGraceMs, () => this.#close());
    }

    #close(code: number = CloseCode.CONSENTED): void {
      if (this.#closing) return;
      this.#closing = true;
      void this.disconnect(code);
    }
  };
}

/** Refuses a player who wants to join. The app gets the reason as the error's `message`. */
function refusal(code: number, reason: ErrorReason): ServerError {
  return new ServerError(code, reason);
}

/** Returns one of the known names or "single", never the value that the client sent. */
function readFormat(options: unknown): MatchFormat {
  const format = field(options, "format");
  return PLAYABLE_FORMATS.find((playable) => playable === format) ?? "single";
}

/** Rejects if the work is not done in time. */
async function withLimit<T>(work: Promise<T>, limitMs: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Not done after ${limitMs} ms`)), limitMs);
  });
  try {
    return await Promise.race([work, limit]);
  } finally {
    clearTimeout(timer);
  }
}

function field(payload: unknown, name: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[name]
    : undefined;
}
