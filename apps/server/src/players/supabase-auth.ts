import type { AuthProvider } from "./accounts.ts";
import { createLoginCheck, projectOrigin } from "./login.ts";

export interface SupabaseSettings {
  /** For example `https://<project>.supabase.co`. Not secret. */
  readonly projectUrl: string;
  /**
   * SECRET: the project's secret key (`sb_secret_...`), or the older `service_role` key. It can do
   * everything in the project, so it belongs only on the server and never into a log.
   */
  readonly secretKey: string;
}

const DELETE_TIMEOUT_MS = 10_000;

/** Supabase Auth, over its HTTP API. Errors never contain the key, a token or a player. */
export function createSupabaseAuth(
  { projectUrl, secretKey }: SupabaseSettings,
  deleteTimeoutMs = DELETE_TIMEOUT_MS,
): AuthProvider {
  const usersUrl = `${projectOrigin(projectUrl)}/auth/v1/admin/users`;
  const headers = keyHeaders(secretKey);
  return {
    checkToken: createLoginCheck({ projectUrl }),
    async deleteUser(playerId) {
      let status: number;
      try {
        const response = await fetch(`${usersUrl}/${encodeURIComponent(playerId)}`, {
          method: "DELETE",
          headers: { ...headers, "content-type": "application/json" },
          // A soft delete would keep the user, and with them everything in our tables.
          body: JSON.stringify({ should_soft_delete: false }),
          redirect: "error",
          signal: AbortSignal.timeout(deleteTimeoutMs),
        });
        status = response.status;
        await response.body?.cancel();
      } catch {
        throw new Error("Supabase Auth could not be reached to delete a user");
      }
      // 404: already gone. If it means anything else, the caller finds the profile still there.
      if ((status < 200 || status > 299) && status !== 404) {
        throw new Error(`Supabase Auth did not delete a user: HTTP ${status}`);
      }
    },
  };
}

/** Checked at the start, because `fetch` would quote a malformed key in its error. */
function keyHeaders(key: string): Record<string, string> {
  if (!/^[\w.-]+$/.test(key)) throw new Error("The secret Supabase key is missing or malformed");
  if (key.startsWith("sb_publishable_")) {
    throw new Error("The Supabase key is the public one, but the server needs the secret one");
  }
  // The new keys are no tokens and go only into `apikey`. The older ones are needed in both.
  if (key.startsWith("sb_")) return { apikey: key };
  if (roleOf(key) !== "service_role") {
    throw new Error("The Supabase key is not the secret one (service_role)");
  }
  return { apikey: key, authorization: `Bearer ${key}` };
}

/** What one of the older keys may do. They are tokens, and the public one looks the same. */
function roleOf(key: string): unknown {
  try {
    return JSON.parse(Buffer.from(key.split(".")[1] ?? "", "base64url").toString()).role;
  } catch {
    return null;
  }
}
