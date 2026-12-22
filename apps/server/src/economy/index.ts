import type { CosmeticSlot, DailyReward, ShopProduct } from "@solitaire-clash/shared";
import type { WatchAccount } from "./account-changes.ts";
import {
  chargeEntryFees,
  type EntryFeeRequest,
  type SettlementResult,
  settleTableMatch,
} from "./arcade-tables.ts";
import type { EconomyConfig } from "./config.ts";
import {
  type EquipRequest,
  equipCosmetic,
  findCosmeticProducts,
  getEquipped,
  listShop,
} from "./cosmetics.ts";
import { claimDailyReward, type DailyClaimResult, getDailyReward } from "./daily-reward.ts";
import { type FriendInvite, type FriendInviteResult, rewardFriendInvite } from "./friend-invite.ts";
import type { Ledger, LedgerResult } from "./ledger.ts";
import { buyProduct, type PurchaseRequest } from "./purchases.ts";
import { grantReward, type RewardRequest } from "./rewards.ts";
import type { Account, TableOutcome } from "./store.ts";

export type { EntryFeeRequest, SettlementResult } from "./arcade-tables.ts";
export * from "./config.ts";
export type { EquipRequest } from "./cosmetics.ts";
export type { DailyClaimResult } from "./daily-reward.ts";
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
  getDailyReward(playerId: string, now: number): Promise<DailyReward>;
  /**
   * Read the clock once per claim and pass it as `now`. A second call on the same day answers
   * `notClaimable`, also if the answer to the first one was lost.
   */
  claimDailyReward(playerId: string, now: number): Promise<DailyClaimResult>;
  grantReward(request: RewardRequest): Promise<LedgerResult>;
  rewardFriendInvite(invite: FriendInvite): Promise<FriendInviteResult>;
  buyProduct(request: PurchaseRequest): Promise<LedgerResult>;
  /** The cosmetics for sale. The same for every player. */
  readonly shop: readonly ShopProduct[];
  /** Like `buyProduct`, but for the products in `shop` only. */
  buyCosmetic(request: PurchaseRequest): Promise<LedgerResult>;
  /** What the player uses in every slot, the defaults included. */
  getEquipped(playerId: string): Promise<Readonly<Record<CosmeticSlot, string>>>;
  equipCosmetic(request: EquipRequest): Promise<void>;
  chargeEntryFees(request: EntryFeeRequest): Promise<readonly [LedgerResult, LedgerResult]>;
  settleTableMatch(matchId: string, outcome: TableOutcome): Promise<SettlementResult>;
}

/** `config` comes from `parseEconomyConfig`, `ledger` from `createLedger`. */
export function createEconomy(config: EconomyConfig, ledger: Ledger): Economy {
  const cosmeticProducts = findCosmeticProducts(config.products);
  return {
    getAccount: ledger.getAccount,
    watchAccount: ledger.watchAccount,
    getDailyReward: (playerId, now) => getDailyReward(config, ledger, playerId, now),
    claimDailyReward: (playerId, now) => claimDailyReward(config, ledger, playerId, now),
    grantReward: (request) => grantReward(config, ledger, request),
    rewardFriendInvite: (invite) => rewardFriendInvite(config, ledger, invite),
    buyProduct: (request) => buyProduct(config.products, ledger, request),
    shop: listShop(cosmeticProducts),
    buyCosmetic: (request) => buyProduct(cosmeticProducts, ledger, request),
    getEquipped: (playerId) => getEquipped(ledger, playerId),
    equipCosmetic: (request) => equipCosmetic(ledger, request),
    chargeEntryFees: (request) => chargeEntryFees(config, ledger, request),
    settleTableMatch: (matchId, outcome) => settleTableMatch(ledger, matchId, outcome),
  };
}
