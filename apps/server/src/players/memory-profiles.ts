import type { ProfileStore } from "./accounts.ts";

/** For tests and development: everything is lost when the server stops. */
export class MemoryProfileStore implements ProfileStore {
  readonly #profiles = new Map<string, { displayName: string; canChangeName: boolean }>();
  readonly #firstName: (playerId: string) => string;

  constructor(firstName: (playerId: string) => string) {
    this.#firstName = firstName;
  }

  async find(playerId: string) {
    const profile = this.#profiles.get(playerId);
    return profile === undefined ? null : { ...profile };
  }

  async findOrCreate(playerId: string) {
    if (!this.#profiles.has(playerId)) {
      const displayName = this.#firstName(playerId);
      this.#profiles.set(playerId, { displayName, canChangeName: true });
    }
    return this.find(playerId);
  }

  async changeName(playerId: string, displayName: string) {
    const profile = this.#profiles.get(playerId);
    if (profile === undefined) throw new Error("No such player");
    if (profile.displayName === displayName) return true;
    if (!profile.canChangeName) return false;
    this.#profiles.set(playerId, { displayName, canChangeName: false });
    return true;
  }

  /** What Supabase and the database do together. */
  async delete(playerId: string): Promise<void> {
    this.#profiles.delete(playerId);
  }
}
