import type { EconomyConfig } from "./config.ts";
import { keyFrom, type Ledger, type LedgerResult } from "./ledger.ts";

export interface FriendInvite {
  /** Who sent the link. */
  readonly inviterId: string;
  /** Who used the link. */
  readonly invitedId: string;
}

export type FriendInviteResult =
  | { readonly status: "rewarded"; readonly result: LedgerResult }
  /** The reward is for the first time only. */
  | { readonly status: "alreadyRewarded" }
  | { readonly status: "selfInvite" };

/**
 * OPEN DECISION: who gets the reward. "Inviting a friend via link grants 100 gems" (CLAUDE.md
 * section 10) reads as the inviter, so that is used until the owner confirms it. This is the only
 * place that knows.
 */
function rewardedPlayer(invite: FriendInvite): string {
  return invite.inviterId;
}

/**
 * Grants the friend invite reward, once per account.
 *
 * OPEN DECISION: when an invite counts (link opened, account created, first match played, ...).
 * Whoever calls this function decides that by calling it.
 */
export async function rewardFriendInvite(
  config: EconomyConfig,
  ledger: Ledger,
  invite: FriendInvite,
): Promise<FriendInviteResult> {
  if (invite.inviterId === invite.invitedId) return { status: "selfInvite" };
  const playerId = rewardedPlayer(invite);
  const idempotencyKey = keyFrom("friendInvite");

  return ledger.store.transaction<FriendInviteResult>(async (tx) => {
    if ((await tx.findEntry(playerId, idempotencyKey)) !== null)
      return { status: "alreadyRewarded" };
    const { changes, items } = config.friendInvite;
    const result = await ledger.applyIn(tx, {
      playerId,
      idempotencyKey,
      rewardId: null,
      event: { type: "rewardGranted", reason: "friendInvite", matchId: null, changes, items },
    });
    return { status: "rewarded", result };
  });
}
