import type { MatchMode } from "@solitaire-clash/shared";
import type { EconomyConfig } from "./config.ts";
import { EconomyError } from "./errors.ts";
import { earlierResult, keyFrom, type Ledger, type LedgerResult } from "./ledger.ts";

export interface PurchaseRequest {
  readonly playerId: string;
  /** Chosen once per purchase by the player's app, so a repeated request is not paid twice. */
  readonly purchaseId: string;
  readonly productId: string;
}

/**
 * Buys a product with coins or gems. A repeated request returns the original purchase, even if the
 * price has changed since.
 */
export async function buyProduct(
  config: EconomyConfig,
  ledger: Ledger,
  { playerId, purchaseId, productId }: PurchaseRequest,
): Promise<LedgerResult> {
  const idempotencyKey = keyFrom("purchase", playerId, purchaseId);

  return ledger.store.transaction(async (tx) => {
    const earlier = await tx.findEntry(idempotencyKey);
    if (earlier !== null) {
      if (earlier.event.type !== "purchase" || earlier.event.productId !== productId) {
        throw new EconomyError("conflict", `Purchase ${purchaseId} was for another product`);
      }
      return earlierResult(earlier);
    }

    const product = config.products.get(productId);
    if (product === undefined) throw new EconomyError("notFound", `No product ${productId}`);
    const { currency, amount } = product.price;
    return ledger.applyIn(tx, {
      playerId,
      idempotencyKey,
      rewardId: null,
      event: {
        type: "purchase",
        purchaseId,
        productId,
        changes: [{ currency, amount: -amount }],
        items: product.items,
      },
    });
  });
}

/** The ranked modes must stay false: nothing purchasable is ever used there (CLAUDE.md 2.6). */
const ITEMS_ALLOWED: Readonly<Record<MatchMode, boolean>> = {
  ranked: false,
  bestOf3: false,
  arcade: true,
  // OPEN DECISION: CLAUDE.md section 7 says "per Arcade rules" for casual and "mode of choice" for
  // friend matches, but section 10 says Arcade only. Off until the owner decides.
  casual: false,
  friend: false,
};

/** Whether power-ups may be used in a match. Check this before a power-up is used up. */
export function areItemsAllowed(mode: MatchMode): boolean {
  return ITEMS_ALLOWED[mode];
}
