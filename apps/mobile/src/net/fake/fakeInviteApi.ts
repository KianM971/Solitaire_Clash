/**
 * Friend invites on the fake server. It mints codes and starts a friend match against the bot,
 * which stands in for the friend. Nothing here is the real invite protocol: the contract has none.
 */

import { type FriendMatchOptions, MATCH_FORMATS } from "@solitaire-clash/shared";
import { type CreatedInvite, type InviteApi, InviteError } from "../invite/inviteApi.ts";
import { buildInviteLink, isInviteCode } from "../invite/inviteLink.ts";
import type { MatchConnection } from "../transport.ts";
import type { FakeServerOptions } from "./fakeServer.ts";
import { createFakeConnection, type FakeConnectionOptions } from "./fakeTransport.ts";

/** Joining this code fails with "expired", to try the error screen. */
export const FAKE_EXPIRED_INVITE_CODE = "EXPIRED";

export interface FakeInviteOptions {
  readonly connection?: FakeConnectionOptions;
  /** How long the simulated friend takes to open the host's link. */
  readonly friendJoinDelayMs?: number;
  /** How long joining a friend's match takes until `matchFound`. */
  readonly joinDelayMs?: number;
  /** For codes. Replace in tests for repeatable runs. */
  readonly random?: () => number;
}

/** CLAUDE.md §7. */
const FRIEND_TIME_LIMIT_MS = 10 * 60_000;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;

export class FakeInviteApi implements InviteApi {
  private readonly options: FakeInviteOptions;
  private readonly minted = new Set<string>();

  constructor(options: FakeInviteOptions = {}) {
    this.options = options;
  }

  /** Codes this instance has handed out. For tests. */
  mintedCodes(): readonly string[] {
    return [...this.minted];
  }

  async createInvite(options?: FriendMatchOptions): Promise<CreatedInvite> {
    const code = this.mintCode();
    const connection = this.openFriendMatch(
      this.options.friendJoinDelayMs ?? 4000,
      // Like the real server, which plays anything else as a single game.
      options !== undefined && Object.hasOwn(MATCH_FORMATS, options.format)
        ? options.format
        : "single",
    );
    return { invite: { code, link: buildInviteLink(code) }, connection };
  }

  async joinInvite(code: string): Promise<MatchConnection> {
    if (!isInviteCode(code)) throw new InviteError("invalidCode");
    if (code === FAKE_EXPIRED_INVITE_CODE) throw new InviteError("notFound");
    // Any other well-formed code works: the friend who made it is on another phone, so this fake
    // server can't know it, or the format they chose. The bot plays the friend.
    return this.openFriendMatch(this.options.joinDelayMs ?? 600, "single");
  }

  private openFriendMatch(
    startAfterMs: number,
    format: FakeServerOptions["format"],
  ): MatchConnection {
    const base = this.options.connection ?? {};
    const { transport, dev, server } = createFakeConnection({
      ...base,
      server: {
        timeLimitMs: FRIEND_TIME_LIMIT_MS,
        ...base.server,
        mode: "friend",
        format,
        bot: { displayName: "Simulated friend", isGhost: false, ...base.server?.bot },
      },
    });
    server.openFriendMatch(startAfterMs);
    return { transport, dev };
  }

  private mintCode(): string {
    const random = this.options.random ?? Math.random;
    for (;;) {
      let code = "";
      for (let index = 0; index < CODE_LENGTH; index++) {
        code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
      }
      if (!this.minted.has(code) && code !== FAKE_EXPIRED_INVITE_CODE) {
        this.minted.add(code);
        return code;
      }
    }
  }
}
