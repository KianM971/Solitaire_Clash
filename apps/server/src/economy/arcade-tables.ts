import type { EconomyConfig } from "./config.ts";
import { EconomyError } from "./errors.ts";
import { keyFrom, type Ledger, type LedgerResult } from "./ledger.ts";
import type { TableMatch, TableOutcome } from "./store.ts";

export interface EntryFeeRequest {
  readonly matchId: string;
  readonly tableId: string;
  readonly playerIds: readonly [string, string];
}

export type SettlementResult =
  | { readonly status: "paid"; readonly payout: LedgerResult }
  /** A draw or a cancelled match. No coins were moved. See `settleTableMatch`. */
  | { readonly status: "awaitingDecision" };

/**
 * Charges both players, or neither. Call it before the match starts. If one of them cannot pay, it
 * throws `insufficientFunds` with that player's id. The results are in the order of `playerIds`.
 */
export async function chargeEntryFees(
  config: EconomyConfig,
  ledger: Ledger,
  { matchId, tableId, playerIds }: EntryFeeRequest,
): Promise<readonly [LedgerResult, LedgerResult]> {
  const [first, second] = playerIds;
  if (first === second) throw new EconomyError("invalid", "A table match needs two players");

  return ledger.store.transaction<readonly [LedgerResult, LedgerResult]>(async (tx) => {
    let match = await tx.findTableMatch(matchId);
    if (match === null) {
      const table = config.tables.get(tableId);
      if (table === undefined) throw new EconomyError("notFound", `No table ${tableId}`);
      const { entryFee, houseCut } = table;
      match = { matchId, tableId, playerIds, entryFee, houseCut, outcome: null };
      await tx.saveTableMatch(match);
    } else if (
      match.tableId !== tableId ||
      !match.playerIds.includes(first) ||
      !match.playerIds.includes(second)
    ) {
      throw new EconomyError("conflict", `Match ${matchId} has another table or other players`);
    }

    const { entryFee } = match;
    const charge = (playerId: string) =>
      ledger.applyIn(tx, {
        playerId,
        idempotencyKey: keyFrom("entryFee", matchId, playerId),
        rewardId: null,
        event: {
          type: "entryFee",
          matchId,
          tableId,
          changes: [{ currency: "coins", amount: -entryFee }],
          items: [],
        },
      });
    return [await charge(first), await charge(second)];
  });
}

/**
 * Ends a match whose entry fees were charged, and pays the winner the pot minus the house cut. A
 * match has one outcome: repeating it pays nothing more, and a different one is an error.
 *
 * OPEN DECISION: what happens to the entry fees after a draw or a cancelled match. Until the owner
 * decides, the outcome is recorded, the fees stay charged and the result is `awaitingDecision`.
 * Giving fees back also needs a fitting event type in the shared contract.
 */
export async function settleTableMatch(
  ledger: Ledger,
  matchId: string,
  outcome: TableOutcome,
): Promise<SettlementResult> {
  return ledger.store.transaction<SettlementResult>(async (tx) => {
    const match = await tx.findTableMatch(matchId);
    if (match === null) {
      throw new EconomyError("notFound", `No entry fees were charged for match ${matchId}`);
    }
    if (outcome.type === "won" && !match.playerIds.includes(outcome.winnerId)) {
      throw new EconomyError("invalid", `${outcome.winnerId} did not play match ${matchId}`);
    }
    if (match.outcome === null) {
      await tx.saveTableMatch({ ...match, outcome });
    } else if (!isSameOutcome(match.outcome, outcome)) {
      throw new EconomyError("conflict", `Match ${matchId} already has another outcome`);
    }

    if (outcome.type !== "won") return { status: "awaitingDecision" };
    const payout = await ledger.applyIn(tx, {
      playerId: outcome.winnerId,
      idempotencyKey: keyFrom("payout", matchId),
      rewardId: null,
      event: {
        type: "payout",
        matchId,
        tableId: match.tableId,
        changes: [{ currency: "coins", amount: payoutOf(match) }],
        items: [],
      },
    });
    return { status: "paid", payout };
  });
}

function payoutOf({ entryFee, houseCut }: TableMatch): number {
  return 2 * entryFee - houseCut;
}

function isSameOutcome(a: TableOutcome, b: TableOutcome): boolean {
  if (a.type === "won" && b.type === "won") return a.winnerId === b.winnerId;
  return a.type === b.type;
}
