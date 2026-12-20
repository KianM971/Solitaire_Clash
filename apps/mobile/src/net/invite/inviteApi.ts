/**
 * Friend invites. The contract has no invite messages yet, so this interface is the client's own
 * seam: the fake server implements it fully, the real server only where the contract allows.
 */
import type { MatchConnection } from "../transport.ts";

export interface Invite {
  readonly code: string;
  /** The link to share. Its format is an open decision (see inviteLink.ts). */
  readonly link: string;
}

export interface CreatedInvite {
  readonly invite: Invite;
  /**
   * The host's match connection. The server sends `matchFound` once the friend has joined; the
   * host does not send `joinQueue`.
   */
  readonly connection: MatchConnection;
}

export interface InviteApi {
  createInvite(): Promise<CreatedInvite>;
  /** Joins the friend's match. The server then sends `matchFound`, as for the host. */
  joinInvite(code: string): Promise<MatchConnection>;
}

/** The step exists in the app but not in the shared contract yet, so the real server can't do it. */
export class NotInContractError extends Error {
  readonly step: string;
  constructor(step: string) {
    super(`${step} is not defined in the contract yet.`);
    this.name = "NotInContractError";
    this.step = step;
  }
}

export type InviteErrorReason = "invalidCode" | "notFound";

export class InviteError extends Error {
  readonly reason: InviteErrorReason;
  constructor(reason: InviteErrorReason) {
    super(reason === "invalidCode" ? "That is not an invite code." : "That invite has expired.");
    this.name = "InviteError";
    this.reason = reason;
  }
}

/** A polite sentence for the player. */
export function inviteErrorText(error: unknown): string {
  if (error instanceof NotInContractError) {
    return "Friend matches on the live server aren't ready yet. Please try again in a later version.";
  }
  if (error instanceof InviteError) {
    return error.reason === "invalidCode"
      ? "This invite link doesn't look right. Ask your friend to send it again."
      : "This invite has expired or was already used. Ask your friend for a new one.";
  }
  return "Something went wrong with the invite. Please try again.";
}
