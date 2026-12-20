import type { JoinQueueMessage } from "@solitaire-clash/shared";

/** How far apart the ratings of two paired players may be. */
export interface RatingRange {
  /** The largest difference for someone who just joined. */
  readonly initial: number;
  /** Added for every second of waiting. There is no upper limit, so nobody waits forever. */
  readonly growthPerSecond: number;
}

/** A proposal: these numbers are not decided yet. */
export const PROPOSED_RATING_RANGE: RatingRange = { initial: 100, growthPerSecond: 10 };

export interface QueuedPlayer {
  readonly playerId: string;
  /** The connection that joined. Every new connection needs its own id. */
  readonly sessionId: string;
  /** Used only to find a fair opponent. During placement this is the hidden rating. */
  readonly rating: number;
}

export interface FoundMatch {
  readonly queue: JoinQueueMessage;
  readonly players: readonly [QueuedPlayer, QueuedPlayer];
}

/** Pairs waiting players. Whether a player may join at all is up to the caller. */
export interface Matchmaker {
  /**
   * A player waits in one queue at a time. Joining another queue leaves the first one. Joining the
   * same queue again keeps the waiting time, and the new connection takes over.
   */
  join(player: QueuedPlayer, queue: JoinQueueMessage): void;
  /**
   * For leaving and for lost connections. Does nothing if the player has since joined from another
   * connection, so an old connection that closes late can't remove them.
   */
  leave(playerId: string, sessionId: string): void;
  /** Takes every pair that fits out of the queues. Call this about once a second. */
  findMatches(): FoundMatch[];
}

interface Entry {
  readonly player: QueuedPlayer;
  readonly queue: JoinQueueMessage;
  readonly joinedAt: number;
}

export function createMatchmaker(
  options: {
    readonly range?: RatingRange;
    /** Milliseconds. */
    readonly now?: () => number;
  } = {},
): Matchmaker {
  const { range = PROPOSED_RATING_RANGE, now = Date.now } = options;

  /** By player id, longest waiting first. */
  const entries = new Map<string, Entry>();

  function findOpponent(entry: Entry, time: number): Entry | null {
    const allowedGap = ({ joinedAt }: Entry) =>
      range.initial + (range.growthPerSecond * (time - joinedAt)) / 1000;

    let best: Entry | null = null;
    let bestGap = Number.POSITIVE_INFINITY;
    for (const other of entries.values()) {
      if (other === entry || !isSameQueue(other.queue, entry.queue)) continue;
      const gap = Math.abs(other.player.rating - entry.player.rating);
      // It has to be close enough for both, so someone who just joined still gets a fair match.
      if (gap < bestGap && gap <= Math.min(allowedGap(entry), allowedGap(other))) {
        best = other;
        bestGap = gap;
      }
    }
    return best;
  }

  return {
    join(player, queue) {
      const earlier = entries.get(player.playerId);
      if (earlier && isSameQueue(earlier.queue, queue)) {
        entries.set(player.playerId, { ...earlier, player });
        return;
      }
      // Deleting first moves the player to the end of the map.
      entries.delete(player.playerId);
      entries.set(player.playerId, { player, queue, joinedAt: now() });
    },

    leave(playerId, sessionId) {
      if (entries.get(playerId)?.player.sessionId === sessionId) entries.delete(playerId);
    },

    findMatches() {
      const time = now();
      const matches: FoundMatch[] = [];
      // A map skips entries that are deleted while looping over it.
      for (const entry of entries.values()) {
        const opponent = findOpponent(entry, time);
        if (!opponent) continue;
        entries.delete(entry.player.playerId);
        entries.delete(opponent.player.playerId);
        matches.push({ queue: entry.queue, players: [entry.player, opponent.player] });
      }
      return matches;
    },
  };
}

function isSameQueue(a: JoinQueueMessage, b: JoinQueueMessage): boolean {
  if (a.mode === "arcade" && b.mode === "arcade") return a.tableId === b.tableId;
  return a.mode === b.mode;
}

/**
 * Checks the shape of an untrusted `joinQueue` message. Null if it is not one. It does not check
 * that the table exists or that the player can pay for it.
 */
export function parseJoinQueue(value: unknown): JoinQueueMessage | null {
  if (typeof value !== "object" || value === null) return null;
  const { mode, tableId } = value as Record<string, unknown>;
  switch (mode) {
    case "ranked":
    case "bestOf3":
    case "casual":
      return { mode };
    case "arcade":
      return tableId === null || typeof tableId === "string" ? { mode, tableId } : null;
    default:
      return null;
  }
}
