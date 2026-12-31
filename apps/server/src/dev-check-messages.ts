/** Checks everything the server sent to one player against the full deal. Used by dev-check.ts. */
import { isDeepStrictEqual } from "node:util";
import {
  addToHistory,
  applyMove,
  type BalanceChange,
  type Balances,
  type BoardShape,
  type Card,
  type FinalStanding,
  type GameState,
  type MatchEndMessage,
  type MatchRules,
  type MatchSnapshot,
  type Move,
  type MoveAcceptedMessage,
  type OpponentProgress,
  type PlayerInfo,
  type RewardGrantedEvent,
  type Seed,
  type SeriesState,
  type ServerMessages,
  startHistory,
  toVisibleState,
  type UndoAcceptedMessage,
  undoLast,
} from "@solitaire-clash/shared";

export type ReceivedMessage = {
  readonly [T in keyof ServerMessages]: { readonly type: T; readonly payload: ServerMessages[T] };
}[keyof ServerMessages];

/** Names of server-only data. Nothing in the contract is called like this. */
const SECRET_KEYS = ["seed", "transform", "deck", "stock", "faceDown", "dealId"];

/** The fields of a type in the contract. TypeScript complains if one is missing or too many. */
const fieldsOf = <T>(fields: Readonly<Record<keyof T, true>>) => Object.keys(fields);

const SNAPSHOT_FIELDS = fieldsOf<MatchSnapshot>({
  matchId: true,
  mode: true,
  format: true,
  series: true,
  rules: true,
  you: true,
  opponents: true,
  progress: true,
  state: true,
  undoCount: true,
  penaltyMs: true,
  startsAt: true,
  endsAt: true,
  result: true,
});

const SERIES_FIELDS = fieldsOf<SeriesState>({
  seriesId: true,
  gameNumber: true,
  wins: true,
  nextGameAt: true,
  result: true,
});
const SERIES_WINS_FIELDS = fieldsOf<SeriesState["wins"][number]>({ playerId: true, wins: true });
const SERIES_RESULT_FIELDS = fieldsOf<NonNullable<SeriesState["result"]>>({
  winnerId: true,
  reason: true,
});

/** Every message that a friend match may send, with its fields. Anything else could be a leak. */
const MESSAGE_FIELDS: { readonly [T in keyof ServerMessages]?: readonly string[] } = {
  inviteCreated: fieldsOf<ServerMessages["inviteCreated"]>({ code: true, expiresAt: true }),
  rematchUpdate: fieldsOf<ServerMessages["rematchUpdate"]>({
    matchId: true,
    wantedBy: true,
    expiresAt: true,
    closed: true,
  }),
  matchFound: SNAPSHOT_FIELDS,
  reconnect: SNAPSHOT_FIELDS,
  moveAccepted: fieldsOf<MoveAcceptedMessage>({ seq: true, revealed: true }),
  undoAccepted: fieldsOf<UndoAcceptedMessage>({
    seq: true,
    state: true,
    undoCount: true,
    penaltyMs: true,
  }),
  moveRejected: fieldsOf<ServerMessages["moveRejected"]>({
    seq: true,
    reason: true,
    state: true,
    undoCount: true,
    penaltyMs: true,
  }),
  opponentProgress: fieldsOf<OpponentProgress>({
    playerId: true,
    board: true,
    connected: true,
    graceEndsAt: true,
    clearedAt: true,
  }),
  clockSync: fieldsOf<ServerMessages["clockSync"]>({ clientSentAt: true, serverTime: true }),
  matchEnd: fieldsOf<MatchEndMessage>({
    matchId: true,
    winnerId: true,
    reason: true,
    forfeit: true,
    endedAt: true,
    series: true,
    standings: true,
    rating: true,
  }),
  seriesUpdate: SERIES_FIELDS,
  // The only economy event of a friend match: it has no entry fee and no purchases.
  economyEvent: fieldsOf<RewardGrantedEvent>({
    id: true,
    createdAt: true,
    changes: true,
    items: true,
    balances: true,
    type: true,
    reason: true,
    matchId: true,
  }),
};
const CHANGE_FIELDS = fieldsOf<BalanceChange>({ currency: true, amount: true });
const BALANCES_FIELDS = fieldsOf<Balances>({ coins: true, gems: true, xp: true });
const BOARD_FIELDS = fieldsOf<BoardShape>({ foundationCount: true, faceDownCounts: true });
const RULES_FIELDS = fieldsOf<MatchRules>({
  rated: true,
  undo: true,
  undoPenaltyMs: true,
  powerUps: true,
});
const PLAYER_FIELDS = fieldsOf<PlayerInfo>({
  playerId: true,
  displayName: true,
  rating: true,
  title: true,
  isGhost: true,
});
const STANDING_FIELDS = fieldsOf<FinalStanding>({
  playerId: true,
  foundationCount: true,
  foundationCountSince: true,
  penaltyMs: true,
  moveCount: true,
});

/**
 * Replays the player's game on the full deal, message by message, and returns the first problem
 * or null. In a series, `messages` are those of one game, up to `matchFound` for the next. The texts never say which card it was, because they are printed.
 *
 * `actions` has what the player sent for each accepted `seq`.
 */
export function findMessageProblem(
  messages: readonly ReceivedMessage[],
  actions: ReadonlyMap<number, Move | "undo">,
  deal: GameState,
  seed: Seed,
): string | null {
  let game = startHistory(deal);
  const seen = new Set<string>();
  const reveal = (cards: readonly Card[]) => {
    for (const card of cards) seen.add(cardName(card));
  };
  for (const column of deal.tableau) reveal(column.faceUp);

  for (const { type, payload } of messages) {
    if (type === "moveAccepted") {
      const { seq, revealed } = payload as MoveAcceptedMessage;
      const action = actions.get(seq);
      if (action === undefined || action === "undo" || seq !== game.state.moveCount) {
        return "moveAccepted answers a move that was not sent";
      }
      const result = applyMove(game.state, action);
      if (!result.ok) return "the server accepted an illegal move";
      if (!isDeepStrictEqual(revealed, result.revealed)) {
        return "moveAccepted does not have exactly the cards that the move turned over";
      }
      reveal(result.revealed);
      game = addToHistory(game, result.state);
    }
    if (type === "undoAccepted") {
      const { seq } = payload as UndoAcceptedMessage;
      const undone = undoLast(game);
      if (undone === null || actions.get(seq) !== "undo" || seq !== game.state.moveCount) {
        return "undoAccepted answers an undo that was not sent";
      }
      game = undone;
    }

    if (JSON.stringify(payload).includes(seed)) return `${type} contains the seed`;
    let problem: string | null = null;
    visitObjects(payload, (object) => {
      if (SECRET_KEYS.some((key) => key in object)) problem = `${type} contains server-only data`;
      if ("suit" in object && "rank" in object && !seen.has(cardName(object as unknown as Card))) {
        problem = `${type} contains a card that the player has not turned over`;
      }
    });
    if (problem !== null) return problem;

    if ("state" in payload && !isDeepStrictEqual(payload.state, toVisibleState(game.state))) {
      return `the state in ${type} is not what the moves so far lead to`;
    }
    if (!hasContractFields(type, payload)) {
      return `${type} has more or less in it than the contract allows`;
    }
  }
  return null;
}

/** Any other field could tell the player about cards that are still hidden from them. */
function hasContractFields(type: keyof ServerMessages, payload: object): boolean {
  const fields = MESSAGE_FIELDS[type];
  if (fields === undefined || !hasExactly(payload, fields)) return false;
  if (type === "rematchUpdate") {
    const { wantedBy } = payload as ServerMessages["rematchUpdate"];
    return wantedBy.every((playerId) => typeof playerId === "string");
  }
  if (type === "opponentProgress") return isOnlyBoard((payload as OpponentProgress).board);
  if (type === "matchEnd") {
    const { standings, series } = payload as MatchEndMessage;
    return (
      standings.every((standing) => hasExactly(standing, STANDING_FIELDS)) &&
      (series === null || hasContractFields("seriesUpdate", series))
    );
  }
  if (type === "economyEvent") {
    const { changes, items, balances } = payload as RewardGrantedEvent;
    return (
      changes.every((change) => hasExactly(change, CHANGE_FIELDS)) &&
      items.length === 0 && // Friend matches give no items.
      hasExactly(balances, BALANCES_FIELDS)
    );
  }
  if (type === "seriesUpdate") {
    const { wins, result } = payload as SeriesState;
    return (
      wins.every((entry) => hasExactly(entry, SERIES_WINS_FIELDS)) &&
      (result === null || hasExactly(result, SERIES_RESULT_FIELDS))
    );
  }
  if (type !== "matchFound" && type !== "reconnect") return true;
  // The state is compared as a whole with the expected one, so it needs no check here.
  const { rules, you, opponents, progress, series, result } = payload as MatchSnapshot;
  return (
    hasExactly(rules, RULES_FIELDS) &&
    [you, ...opponents].every((player) => hasExactly(player, PLAYER_FIELDS)) &&
    progress.every((entry) => hasContractFields("opponentProgress", entry)) &&
    (series === null || hasContractFields("seriesUpdate", series)) &&
    (result === null || hasContractFields("matchEnd", result))
  );
}

function isOnlyBoard(board: BoardShape): boolean {
  return (
    hasExactly(board, BOARD_FIELDS) &&
    Number.isInteger(board.foundationCount) &&
    board.faceDownCounts.length === 7 &&
    board.faceDownCounts.every(Number.isInteger)
  );
}

function hasExactly(object: object, keys: readonly string[]): boolean {
  return isDeepStrictEqual(Object.keys(object).sort(), [...keys].sort());
}

function visitObjects(value: unknown, visit: (object: Record<string, unknown>) => void): void {
  if (typeof value !== "object" || value === null) return;
  if (!Array.isArray(value)) visit(value as Record<string, unknown>);
  for (const child of Object.values(value)) visitObjects(child, visit);
}

function cardName({ suit, rank }: Card): string {
  return `${suit} ${rank}`;
}
