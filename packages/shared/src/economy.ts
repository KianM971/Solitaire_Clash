/** Changed only by the server, through the ledger. The client only displays them. */
export type Currency = "coins" | "gems" | "xp";

export type Balances = Readonly<Record<Currency, number>>;

export interface BalanceChange {
  readonly currency: Currency;
  /** A whole number. Negative when the player pays. */
  readonly amount: number;
}

/** A change to the inventory: power-ups and cosmetics. */
export interface ItemChange {
  readonly itemId: string;
  /** A whole number. Negative when items are used up. */
  readonly quantity: number;
}

export type RewardReason =
  | "matchPlayed"
  | "quest"
  | "streak"
  | "levelUp"
  | "rankUp"
  | "season"
  | "battlePass"
  | "chest"
  | "friendInvite";

interface EconomyEventBase {
  /** The ledger entry. Ignore an event whose id was already handled. */
  readonly id: string;
  /** Server time in ms. */
  readonly createdAt: number;
  readonly changes: readonly BalanceChange[];
  readonly items: readonly ItemChange[];
  /** Balances after this event. Display these instead of adding up changes. */
  readonly balances: Balances;
}

export interface RewardGrantedEvent extends EconomyEventBase {
  readonly type: "rewardGranted";
  readonly reason: RewardReason;
  /** Set when the reward came from a match. */
  readonly matchId: string | null;
}

/** Anything bought, with coins, gems or real money (Apple in-app purchase). */
export interface PurchaseEvent extends EconomyEventBase {
  readonly type: "purchase";
  readonly purchaseId: string;
  readonly productId: string;
}

/** Coins paid to join an Arcade table. */
export interface EntryFeeEvent extends EconomyEventBase {
  readonly type: "entryFee";
  readonly matchId: string;
  readonly tableId: string;
}

/** Coins won at an Arcade table. */
export interface PayoutEvent extends EconomyEventBase {
  readonly type: "payout";
  readonly matchId: string;
  readonly tableId: string;
}

export type EconomyEvent = RewardGrantedEvent | PurchaseEvent | EntryFeeEvent | PayoutEvent;
