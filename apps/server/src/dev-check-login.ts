/** DEVELOPMENT ONLY: how the check gets players for a server with a real login. */

/**
 * A new guest in Supabase, like in an app that is opened for the first time. Returns the login
 * token. Neither `projectUrl` nor `publicKey` is secret: they are the ones that the app has.
 */
export async function signInAsGuest(projectUrl: string, publicKey: string): Promise<string> {
  if (!publicKey.startsWith("sb_publishable_")) {
    throw new Error("SUPABASE_PUBLISHABLE_KEY must be the public key (sb_publishable_...)");
  }
  let response: Response;
  try {
    response = await fetch(new URL("/auth/v1/signup", projectUrl), {
      method: "POST",
      headers: { apikey: publicKey, "content-type": "application/json" },
      body: JSON.stringify({ data: {} }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new Error("Supabase did not answer. Is SUPABASE_URL right?");
  }
  const body = (await response.json().catch(() => null)) as {
    readonly access_token?: unknown;
    readonly error_code?: unknown;
  } | null;
  if (response.ok && typeof body?.access_token === "string") return body.access_token;
  if (response.status === 429) {
    throw new Error("Supabase allows no more new guests for now. Try again in an hour");
  }
  const reason = typeof body?.error_code === "string" ? `, ${body.error_code}` : "";
  throw new Error(`Supabase refused a new guest (HTTP ${response.status}${reason})`);
}
