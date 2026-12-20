/**
 * Friend invites on the real server: only what the contract allows, which today is nothing. The
 * contract has no message or room to create an invite, look up a code or join a friend's match,
 * so both steps fail with NotInContractError, and the UI says so politely.
 *
 * When Kian adds them, this is where they go (for example `client.create(...)` for the host and
 * `client.joinById(code)` if the invite code turns out to be the room id).
 */
import type { CreatedInvite, InviteApi } from "../invite/inviteApi.ts";
import { NotInContractError } from "../invite/inviteApi.ts";
import type { MatchConnection } from "../transport.ts";

export class ColyseusInviteApi implements InviteApi {
  async createInvite(): Promise<CreatedInvite> {
    throw new NotInContractError("Creating a friend invite");
  }

  async joinInvite(_code: string): Promise<MatchConnection> {
    throw new NotInContractError("Joining a friend invite");
  }
}
