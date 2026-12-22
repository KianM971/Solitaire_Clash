import type { DailyReward } from "@solitaire-clash/shared";
import type { WatchAccount } from "./account-changes.ts";
import {
  chargeEntryFees,
  type EntryFeeRequest,
  type SettlementResult,
  settleTableMatch,
} from "./arcade-tables.ts";
import type { EconomyConfig } from "./config.ts";
import { getDailyReward } from "./daily-reward.ts";
import { type FriendInvite, type FriendInviteResult, rewardFriendInvite } from "./friend-invite.ts";
import type { Ledger, LedgerResult } from "./ledger.ts";
import { buyProduct, type PurchaseRequest } from "./purchases.ts";
import { grantReward, type RewardRequest } from "./rewards.ts";
import type { Account, TableOutcome } from "./store.ts";

export type { EntryFeeRequest, SettlementResult } from "./arcade-tables.ts";
export * from "./config.ts";
export * from "./errors.ts";
export type { FriendInvite, FriendInviteResult } from "./friend-invite.ts";
export * from "./ledger.ts";
export { createMemoryStore } from "./memory-store.ts";
export { areItemsAllowed, type PurchaseRequest } from "./purchases.ts";
export type { RewardRequest } from "./rewards.ts";
export type * from "./store.ts";

/**
 * What the rest of the server uses. Every method can safely be called again after a failure or a
 * lost answer: nothing is granted or charged twice. Problems reject with an `EconomyError`.
 */
export interface Economy {
  getAccount(playerId: string): Promise<Account>;
  /** Reports every change, wherever in the server it was made. */
  readonly watchAccount: WatchAccount;
  /** `now` is the server time in ms. */
  getDailyReward(now: number): DailyReward;
  grantReward(request: RewardRequest): Promise<LedgerResult>;
  rewardFriendInvite(invite: FriendInvite): Promise<FriendInviteResult>;
  buyProduct(request: PurchaseRequest): Promise<LedgerResult>;
  chargeEntryFees(request: EntryFeeRequest): Promise<readonly [LedgerResult, LedgerResult]>;
  settleTableMatch(matchId: string, outcome: TableOutcome): Promise<SettlementResult>;
}

/** `config` comes from `parseEconomyConfig`, `ledger` from `createLedger`. */
export function createEconomy(config: EconomyConfig, ledger: Ledger): Economy {
  return {
    getAccount: ledger.getAccount,
    watchAccount: ledger.watchAccount,
    getDailyReward: (now) => getDailyReward(config, now),
    grantReward: (request) => grantReward(config, ledger, request),
    rewardFriendInvite: (invite) => rewardFriendInvite(config, ledger, invite),
    buyProduct: (request) => buyProduct(config, ledger, request),
    chargeEntryFees: (request) => chargeEntryFees(config, ledger, request),
    settleTableMatch: (matchId, outcome) => settleTableMatch(ledger, matchId, outcome),
  };
}
