import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { type Client, CloseCode, type Deferred, ErrorCode, logger, Room } from "@colyseus/core";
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
import { checkLogin, type PlayerIdentity, refusal } from "../players/accounts.ts";
import { type MatchConfig, timeLimitFor } from "./config.ts";
import type { Match, PlayResult, UndoResult } from "./match.ts";
import { MatchRecorder } from "./match-recorder.ts";
import { Rematch } from "./rematch.ts";
import { withLimit, withRetries } from "./retry.ts";
import { findRewards } from "./rewards.ts";
import { Series } from "./series.ts";
import type { Deal, MatchServices, MoveRecord } from "./services.ts";

/** What a host can choose. */
const PLAYABLE_FORMATS: readonly MatchFormat[] = ["single", "timeLimit", "bestOf3"];

interface Player {
  readonly sessionId: string;
  /** For the next match. A running one keeps what it started with. */
  info: PlayerInfo;
  /** The player who created the match and shares the invite. */
  readonly isHost: boolean;
  connected: boolean;
  /** Came back and did not ask for the match yet, so a reward may have been missed. */
  hasJustReturned: boolean;
  /** Quit after the first game started, or did not come back in time. This is final. */
  hasLeft: boolean;
  /** The seat of a player who was disconnected, until they come back or their time is up. */
  heldSeat: Deferred<Client> | null;
  /** Tells the accounts that this room has nothing more to do for the player. */
  readonly exit: () => void;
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
    /** Saves the series and pays for it. A new one for each series. */
    #recorder: MatchRecorder | null = null;
    /** One for each series in this room that is over but not saved and paid yet. Never reject. */
    readonly #unsaved = new Set<Promise<void>>();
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

    static override onAuth(token: string | undefined): Promise<PlayerIdentity> {
      return checkLogin(services.accounts, token);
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
      const { sessionId } = client;
      const exit = services.accounts.enter(identity.playerId, {
        onNameChange: (displayName) => {
          const player = this.#players.get(sessionId);
          if (player !== undefined) player.info = { ...player.info, displayName };
        },
        leaveMatches: () => this.#dismiss(sessionId),
        onDeleted: () => {},
      });
      this.#players.set(sessionId, {
        sessionId,
        info: {
          playerId: identity.playerId,
          displayName: identity.displayName,
          title: identity.title,
          rating: null, // Friend matches are unrated.
          isGhost: false,
        },
        isHost: players.length === 0,
        connected: true,
        hasJustReturned: false,
        hasLeft: false,
        heldSeat: null,
        exit,
        progressTimer: undefined,
      });
      if (players.length === 0) this.#sendInvite(sessionId);
      void this.#startWhenReady();
    }

    /** The connection was lost. Keeps the seat, then Colyseus calls onReconnect or onLeave. */
    override onDrop(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined || player.hasLeft || this.#closing) return;
      // Sharing the invite usually means leaving the app, so a waiting host gets longer.
      const holdMs =
        this.#match === null && player.isHost
          ? Math.max(this.#inviteEndsAt - Date.now(), 0)
          : config.reconnectGraceMs;
      player.connected = false;
      this.#match?.disconnected(player.info.playerId, Date.now() + holdMs);
      this.#sendProgress(player);
      // Rejects if the player does not come back. Colyseus then calls onLeave by itself.
      player.heldSeat = this.allowReconnection(client, holdMs / 1000);
      player.heldSeat.catch(() => {});
      this.#announceWait();
    }

    override onReconnect(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined) return;
      player.connected = true;
      player.hasJustReturned = true;
      player.heldSeat = null;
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
      if (player === undefined || player.hasLeft || this.#closing) return;
      this.#leave(player, player.connected ? "quit" : "disconnect");
    }

    #leave(player: Player, kind: "quit" | "disconnect"): void {
      if (this.#series !== null) {
        player.hasLeft = true;
        // Once the series has a result, this changes nothing about it.
        this.#endSeries((series) => series.leave(player.info.playerId, kind, Date.now()));
        this.#closeRematch("left");
        return;
      }
      this.#players.delete(player.sessionId);
      player.exit();
      if (player.isHost) this.#close();
    }

    /** The player is deleting the account. Resolves when their matches here are saved and paid. */
    async #dismiss(sessionId: string): Promise<void> {
      const player = this.#players.get(sessionId);
      if (player !== undefined && !player.hasLeft && !this.#closing) {
        this.#leave(player, "quit");
        player.heldSeat?.reject(new Error("The account is being deleted"));
        this.clients.get(sessionId)?.leave(CloseCode.CONSENTED);
      }
      await Promise.all(this.#unsaved);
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
      await this.#waitUntilSaved();
      for (const player of this.#players.values()) player.exit();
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
      const givesUpAt = Date.now() + config.dealWaitMs;
      const taking = withRetries(() => services.deals.take(this.#usedDealIds), {
        givesUpAt: () => givesUpAt,
      });
      const deal = await withLimit(taking, config.dealWaitMs);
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
        this.#recorder = this.#createRecorder();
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
      this.#recorder?.matchStarted({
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
      });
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
        const { seq } = result.message;
        this.#recorder?.moveAccepted({ matchId, playerId, seq, move, playedAt: now });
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
        this.#recorder?.matchEnded({ matchId: match.matchId, winnerId, reason, endedAt });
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
      const series = this.#series;
      const recorder = this.#recorder;
      if (series === null || recorder === null) return;
      if (series.allowsRematch) this.#openRematch(series.match.matchId);
      else this.#closeLater();

      const { state, finished } = series;
      if (state !== null && state.result !== null && state.result.reason !== "aborted") {
        const { winnerId, reason } = state.result;
        const { seriesId } = state;
        recorder.seriesEnded({ seriesId, winnerId, reason, endedAt: Date.now() });
      }
      const rewards = finished === null ? [] : findRewards(finished, config.minMovesWithoutWin);
      const saved = recorder.finish(rewards).then(() => {
        this.#unsaved.delete(saved);
      });
      this.#unsaved.add(saved);
    }

    #createRecorder(): MatchRecorder {
      return new MatchRecorder({
        services,
        saveRetryMs: config.saveRetryMs,
        onReward: (playerId, event) => {
          const player = [...this.#players.values()].find(({ info }) => info.playerId === playerId);
          if (player !== undefined) this.#send(player.sessionId, "economyEvent", event);
        },
      });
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

    /** Only a closed room waits for this, and not for ever. */
    async #waitUntilSaved(): Promise<void> {
      try {
        await withLimit(Promise.all(this.#unsaved), config.saveWaitMs);
      } catch {
        // They are still tried again for a while, but a stop of the server ends that.
        const matchIds = [...this.#matchIds].join(", ");
        logger.error(
          `Stopped waiting for the rewards and records of a room with these matches: ${matchIds}`,
        );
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
      // After the snapshot, because the app ignores a reward for a match that it does not know.
      if (player.hasJustReturned) this.#repeatReward(player);
      if (type === "reconnect") player.hasJustReturned = false;
    }

    /** For a player who was away when it was paid. The app ignores one that it has already. */
    #repeatReward(player: Player): void {
      const reward = this.#recorder?.rewardOf(player.info.playerId) ?? null;
      if (reward !== null) this.#send(player.sessionId, "economyEvent", reward);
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

/** Returns one of the known names or "single", never the value that the client sent. */
function readFormat(options: unknown): MatchFormat {
  const format = field(options, "format");
  return PLAYABLE_FORMATS.find((playable) => playable === format) ?? "single";
}

function field(payload: unknown, name: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[name]
    : undefined;
}
