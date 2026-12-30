import { randomInt } from "node:crypto";
import { and, type Database, eq, isNull, profiles, sql } from "@solitaire-clash/db";
import type { ProfileStore } from "../players/accounts.ts";
import { StorageError, safely } from "./database.ts";

/** Broken by a profile without a user in Supabase Auth. */
const NO_SUCH_USER = "profiles_id_users_id_fk";

/** Keeps profiles in Postgres. Player ids must be UUIDs. */
export function createPostgresProfiles(db: Database): ProfileStore {
  async function find(playerId: string) {
    const [row] = await safely(() =>
      db
        .select({ displayName: profiles.displayName, nameChangedAt: profiles.nameChangedAt })
        .from(profiles)
        .where(eq(profiles.id, playerId)),
    );
    if (row === undefined) return null;
    return { displayName: row.displayName, canChangeName: row.nameChangedAt === null };
  }

  return {
    find,

    async findOrCreate(playerId) {
      const profile = await find(playerId);
      if (profile !== null) return profile;
      const displayName = `Player-${randomInt(1000, 10_000)}`; // Not unique, and need not be.
      try {
        // A trigger creates the wallet. If another login is faster, that one's profile counts.
        await safely(() =>
          db.insert(profiles).values({ id: playerId, displayName }).onConflictDoNothing(),
        );
      } catch (error) {
        // The token of a deleted account. It stays valid for a while, but gets no new profile.
        if (error instanceof StorageError && error.constraint === NO_SUCH_USER) return null;
        throw error;
      }
      return find(playerId);
    },

    async changeName(playerId, displayName) {
      // One statement, so that of two changes at once the second one finds the first.
      const changed = await safely(() =>
        db
          .update(profiles)
          .set({ displayName, nameChangedAt: sql`now()` })
          .where(
            and(
              eq(profiles.id, playerId),
              isNull(profiles.nameChangedAt),
              sql`${profiles.displayName} <> ${displayName}`,
            ),
          )
          .returning({ id: profiles.id }),
      );
      if (changed.length > 0) return true;
      const profile = await find(playerId);
      if (profile === null) throw new Error("No such player");
      return profile.displayName === displayName;
    },
  };
}
