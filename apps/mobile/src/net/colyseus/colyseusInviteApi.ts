/**
 * Friend invites on the real server. The host creates a room and gets its secret code with
 * `inviteCreated`; the friend joins the room with that code. Then the server sends `matchFound`
 * to both, so nobody sends `joinQueue`.
 */
import {
  FRIEND_MATCH_ROOM,
  type FriendMatchOptions,
  type InviteCreatedMessage,
} from "@solitaire-clash/shared";
import {
  type CreatedInvite,
  type InviteApi,
  InviteError,
  isErrorReason,
} from "../invite/inviteApi.ts";
import { buildInviteLink, isInviteCode } from "../invite/inviteLink.ts";
import type { ServerEndpoint, ServerPlaceholders } from "../serverConfig.ts";
import type { MatchConnection, MatchTransport } from "../transport.ts";
import { type ColyseusDeps, openRoom } from "./connectColyseus.ts";

/** An address that nobody answers on would otherwise keep the player waiting for a minute. */
export const ANSWER_LIMIT_MS = 10_000;

/** Colyseus's own code for a room that does not exist, or that nobody may join any more. */
const INVALID_ROOM_ID = 522;

export class ColyseusInviteApi implements InviteApi {
  private readonly endpoint: ServerEndpoint;
  private readonly config: Pick<ServerPlaceholders, "getAuthToken">;
  private readonly deps: ColyseusDeps;

  constructor(
    endpoint: ServerEndpoint,
    config: Pick<ServerPlaceholders, "getAuthToken">,
    deps: ColyseusDeps = {},
  ) {
    this.endpoint = endpoint;
    this.config = config;
    this.deps = deps;
  }

  async createInvite(options: FriendMatchOptions = { format: "single" }): Promise<CreatedInvite> {
    const { transport, joined } = openRoom(
      this.endpoint,
      this.config,
      (client) => client.create(FRIEND_MATCH_ROOM, options),
      this.deps,
    );
    // Listen before the room is there, so the message cannot be missed.
    const created = new Promise<InviteCreatedMessage>((resolve) => {
      const stop = transport.onMessage("inviteCreated", (message) => {
        stop();
        resolve(message);
      });
    });
    const { code } = await answerOf(
      transport,
      joined.then(() => created),
    );
    return {
      invite: { code, link: buildInviteLink(code) },
      connection: { transport, dev: null },
    };
  }

  async joinInvite(code: string): Promise<MatchConnection> {
    if (!isInviteCode(code)) throw new InviteError("invalidCode");
    const { transport, joined } = openRoom(
      this.endpoint,
      this.config,
      (client) => client.joinById(code),
      this.deps,
    );
    await answerOf(transport, joined);
    return { transport, dev: null };
  }
}

/** Waits for the server, but not forever. Leaves the room if it does not work out. */
async function answerOf<T>(transport: MatchTransport, answer: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopListening = () => {};
  const failed = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new InviteError("unreachable")), ANSWER_LIMIT_MS);
    stopListening = transport.onStatusChange((status) => {
      // A failed join rejects `answer` too, and says why. Let that one go first.
      if (status === "closed") setTimeout(() => reject(new InviteError("unreachable")), 0);
    });
  });
  try {
    return await Promise.race([answer, failed]);
  } catch (error) {
    transport.leave();
    throw toInviteError(error);
  } finally {
    clearTimeout(timer);
    stopListening();
  }
}

/** If the server refuses a player, the error's message is the contract's `ErrorReason`. */
export function toInviteError(error: unknown): InviteError {
  if (error instanceof InviteError) return error;
  if (error instanceof Error) {
    if (isErrorReason(error.message)) return new InviteError(error.message);
    if ("code" in error && error.code === INVALID_ROOM_ID) return new InviteError("notFound");
  }
  return new InviteError("unreachable");
}
