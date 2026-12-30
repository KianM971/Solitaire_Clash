import {
  type AccountClientMessages,
  type CosmeticSlot,
  DEFAULT_COSMETICS,
  parsePlayerName,
} from "@solitaire-clash/shared";

/**
 * Plenty for a UUID and for every id in the config. Longer ones are not worth storing, and some
 * characters outside of ASCII cannot be stored by Postgres or not told apart there.
 */
const ID = /^[\x20-\x7e]{1,100}$/;

/** Null if the client sent anything else than the contract says. */
export function parseBuyProduct(payload: unknown): AccountClientMessages["buyProduct"] | null {
  const { purchaseId, productId } = fieldsOf(payload);
  return isId(purchaseId) && isId(productId) ? { purchaseId, productId } : null;
}

/** Null if the client sent anything else than the contract says. */
export function parseEquip(payload: unknown): AccountClientMessages["equip"] | null {
  const { slot, itemId } = fieldsOf(payload);
  return isSlot(slot) && isId(itemId) ? { slot, itemId } : null;
}

/** The name as it is stored. Null if it is not allowed. */
export function parseDisplayName(payload: unknown): string | null {
  return parsePlayerName(fieldsOf(payload).displayName);
}

function fieldsOf(payload: unknown): Readonly<Record<string, unknown>> {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)
    : {};
}

function isId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function isSlot(value: unknown): value is CosmeticSlot {
  // Not `in`, which also finds inherited names such as "constructor".
  return typeof value === "string" && Object.hasOwn(DEFAULT_COSMETICS, value);
}
