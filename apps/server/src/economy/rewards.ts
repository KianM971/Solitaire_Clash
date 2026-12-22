import type { ConfiguredRewardReason, EconomyConfig } from "./config.ts";
import { EconomyError } from "./errors.ts";
import { earlierResult, keyFrom, type Ledger, type LedgerResult } from "./ledger.ts";
import type { EconomyTransaction } from "./store.ts";

export type RewardRequest = {
  readonly playerId: string;
  /** Which of the configured rewards for this reason. */
  readonly rewardId: string;
} & (
  | { readonly reason: "matchPlayed"; readonly matchId: string }
  | {
      readonly reason: Exclude<ConfiguredRewardReason, "matchPlayed">;
      /**
       * What earned the reward, such as the id of the assigned quest or of the season. Each source
       * pays a player once per reason.
       */
      readonly sourceId: string;
      /** Set when the reward came from a match. */
      readonly matchId: string | null;
    }
);

/**
 * Grants a configured reward. Deciding that it was earned is up to the caller. A repeated request
 * returns the original reward, even if the configured amounts have changed since.
 */
export async function grantReward(
  config: EconomyConfig,
  ledger: Ledger,
  request: RewardRequest,
): Promise<LedgerResult> {
  return ledger.store.transaction((tx) => grantRewardIn(config, ledger, tx, request));
}

/** Grants a reward as part of a larger transaction. Let its errors through, so all is undone. */
export async function grantRewardIn(
  config: EconomyConfig,
  ledger: Ledger,
  tx: EconomyTransaction,
  request: RewardRequest,
): Promise<LedgerResult> {
  const { playerId, reason, rewardId, matchId } = request;
  const sourceId = request.reason === "matchPlayed" ? request.matchId : request.sourceId;
  const idempotencyKey = rewardKey(reason, playerId, sourceId);

  const earlier = await tx.findEntry(idempotencyKey);
  if (earlier !== null) {
    const { event } = earlier;
    const isSameRequest =
      earlier.rewardId === rewardId && event.type === "rewardGranted" && event.matchId === matchId;
    if (!isSameRequest) {
      throw new EconomyError("conflict", `${reason} ${sourceId} already gave another reward`);
    }
    return earlierResult(earlier);
  }

  const reward = config.rewards[reason].get(rewardId);
  if (reward === undefined) {
    throw new EconomyError("notFound", `No ${reason} reward is configured as ${rewardId}`);
  }
  return ledger.applyIn(tx, {
    playerId,
    idempotencyKey,
    rewardId,
    event: { type: "rewardGranted", reason, matchId, ...reward },
  });
}

/** The ledger key of a granted reward, to grant it or to look it up. */
export function rewardKey(
  reason: ConfiguredRewardReason,
  playerId: string,
  sourceId: string,
): string {
  return keyFrom("reward", reason, playerId, sourceId);
}
