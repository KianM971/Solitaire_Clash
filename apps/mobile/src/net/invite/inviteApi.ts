/** Friend invites, the same for the fake and the real server. */
import type { ErrorReason, FriendMatchOptions } from "@solitaire-clash/shared";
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
  /** Without options it is a single game. The friend cannot change the format. */
  createInvite(options?: FriendMatchOptions): Promise<CreatedInvite>;
  /** Joins the friend's match. The server then sends `matchFound`, as for the host. */
  joinInvite(code: string): Promise<MatchConnection>;
}

/** Every `ErrorReason` in the contract. TypeScript complains if one is missing. */
const SERVER_REASONS: Readonly<Record<ErrorReason, true>> = {
  unauthorized: true,
  attestationFailed: true,
  insufficientFunds: true,
  alreadyInMatch: true,
  matchFull: true,
  inviteExpired: true,
  versionTooOld: true,
  internal: true,
};

export function isErrorReason(value: string): value is ErrorReason {
  return Object.hasOwn(SERVER_REASONS, value);
}

export type InviteErrorReason =
  | ErrorReason
  /** Not even the shape of a code. */
  | "invalidCode"
  /** No match waits behind this code (any more). */
  | "notFound"
  /** The server did not answer. */
  | "unreachable";

export class InviteError extends Error {
  readonly reason: InviteErrorReason;
  constructor(reason: InviteErrorReason) {
    super(`Invite failed: ${reason}`);
    this.name = "InviteError";
    this.reason = reason;
  }
}

/** A polite sentence for the player. */
export function inviteErrorText(error: unknown): string {
  return inviteReasonText(error instanceof InviteError ? error.reason : "internal");
}

export function inviteReasonText(reason: InviteErrorReason): string {
  switch (reason) {
    case "invalidCode":
      return "This doesn't look like an invite code. Ask your friend to send it again.";
    case "notFound":
    case "inviteExpired":
      return "This invite has expired or was already used. Make a new one, or ask your friend to.";
    case "matchFull":
      return "Someone else has already joined this match.";
    case "alreadyInMatch":
      return "A player with your name is already in this match. Pick another name and try again.";
    case "unauthorized":
      return "The server didn't accept your name. Pick another one and try again.";
    case "versionTooOld":
      return "Please update the app to play.";
    case "unreachable":
      return "Couldn't reach the game server. Check that you are on the right Wi-Fi and that the server is running.";
    default:
      return "Something went wrong with the match. Please try again.";
  }
}
