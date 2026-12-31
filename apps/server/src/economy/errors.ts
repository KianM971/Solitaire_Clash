export type EconomyErrorCode =
  /** A currency would drop below zero. */
  | "insufficientFunds"
  /** An item count would drop below zero. */
  | "insufficientItems"
  /** The player has this cosmetic already. Having it twice would be worth nothing. */
  | "alreadyOwned"
  /** The player wants to use a cosmetic they do not have. */
  | "notOwned"
  /** A balance or item count would become too large to store exactly. */
  | "overflow"
  /** The same key, match or purchase was used before with different content. */
  | "conflict"
  /** Malformed input: a bug in the calling code, or an unchecked client message. */
  | "invalid"
  /** No such reward, product, cosmetic, table or table match. */
  | "notFound";

/**
 * Whether the same request can work a little later, because the connection to the database was lost.
 * It may have been carried out all the same, if only the answer got lost. So repeat it only if that
 * does no harm. A store marks such an error with `isTemporary: true`.
 */
export function isTemporary(error: unknown): boolean {
  return error instanceof Error && "isTemporary" in error && error.isTemporary === true;
}

/** Nothing was changed when this is thrown. */
export class EconomyError extends Error {
  readonly code: EconomyErrorCode;
  /** Whose account caused the error, for example which of two players cannot pay. */
  readonly playerId: string | null;

  constructor(code: EconomyErrorCode, message: string, playerId: string | null = null) {
    super(message);
    this.name = "EconomyError";
    this.code = code;
    this.playerId = playerId;
  }
}
