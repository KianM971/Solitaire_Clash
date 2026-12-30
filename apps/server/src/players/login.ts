import { createPublicKey, type JsonWebKey, type KeyObject, verify } from "node:crypto";

export type LoginResult =
  | {
      readonly ok: true;
      readonly playerId: string;
      /** Signed in anonymously, without Apple or any other way to come back. */
      readonly isGuest: boolean;
    }
  | {
      readonly ok: false;
      /**
       * "expiredToken": the client should refresh its session and try again.
       * "keysUnavailable": Supabase could not be reached, so nobody can be checked right now.
       */
      readonly reason: "invalidToken" | "expiredToken" | "keysUnavailable";
    };

/** Checks the access token a client sent. Anything that is not fully proven is refused. */
export type LoginCheck = (token: unknown) => Promise<LoginResult>;

type Algorithm = "ES256" | "RS256";

interface SigningKey {
  readonly algorithm: Algorithm;
  readonly key: KeyObject;
}

/** The `aud` claim Supabase gives to signed-in users. */
const AUDIENCE = "authenticated";

/** How long a withdrawn key can stay accepted here. Supabase itself caches for 10 minutes too. */
const KEYS_MAX_AGE_MS = 10 * 60_000;

/** Tokens with made-up key ids must not be able to trigger a request each. */
const UNKNOWN_KEY_REFETCH_MS = 30_000;

const FETCH_TIMEOUT_MS = 5_000;

/** Supabase's user ids, always written like this. */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const INVALID: LoginResult = { ok: false, reason: "invalidToken" };

/** `projectUrl` is the Supabase project URL, for example `https://<project>.supabase.co`. */
export function createLoginCheck(options: {
  readonly projectUrl: string;
  /** Milliseconds since 1970. */
  readonly now?: () => number;
}): LoginCheck {
  const { projectUrl, now = Date.now } = options;
  const issuer = `${projectOrigin(projectUrl)}/auth/v1`;
  const findKey = createKeyFinder(`${issuer}/.well-known/jwks.json`, now);

  return async (token) => {
    const parsed = parseToken(token);
    if (!parsed) return INVALID;
    const { header, claims, signedText, signature } = parsed;

    // "crit" lists extensions that must be understood. There are none here.
    if (!isAlgorithm(header.alg) || typeof header.kid !== "string" || "crit" in header) {
      return INVALID;
    }

    let signingKey: SigningKey | undefined;
    try {
      signingKey = await findKey(header.kid);
    } catch {
      return { ok: false, reason: "keysUnavailable" };
    }
    // The key decides the algorithm. The token only gets to agree.
    if (signingKey?.algorithm !== header.alg) return INVALID;

    const { key } = signingKey;
    // `dsaEncoding` is the signature format of ES256 tokens. RSA keys ignore it.
    if (!verify("sha256", signedText, { key, dsaEncoding: "ieee-p1363" }, signature)) {
      return INVALID;
    }

    const { iss, aud, exp, nbf, sub, is_anonymous } = claims;
    const seconds = now() / 1000;
    if (iss !== issuer) return INVALID;
    if (aud !== AUDIENCE && !(Array.isArray(aud) && aud.includes(AUDIENCE))) return INVALID;
    if (typeof sub !== "string" || !UUID.test(sub)) return INVALID;
    if (nbf !== undefined && !(typeof nbf === "number" && nbf <= seconds)) return INVALID;
    if (typeof exp !== "number") return INVALID;
    if (exp <= seconds) return { ok: false, reason: "expiredToken" };
    return { ok: true, playerId: sub, isGuest: is_anonymous === true };
  };
}

/** Throws unless the URL is safe to send logins and keys to. */
export function projectOrigin(projectUrl: string): string {
  // `new URL` would quote the value in its error, and that can be a key in the wrong setting.
  if (!URL.canParse(projectUrl)) throw new Error("The Supabase project URL is malformed");
  const url = new URL(projectUrl);
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal)) {
    throw new Error("The Supabase project URL must use https");
  }
  return url.origin;
}

function isAlgorithm(value: unknown): value is Algorithm {
  return value === "ES256" || value === "RS256";
}

function parseToken(token: unknown) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || !parts.every((part) => /^[\w-]+$/.test(part))) return null;
  const [headerPart, claimsPart, signaturePart] = parts as [string, string, string];
  const header = parseObject(headerPart);
  const claims = parseObject(claimsPart);
  if (!header || !claims) return null;
  return {
    header,
    claims,
    signedText: Buffer.from(`${headerPart}.${claimsPart}`),
    signature: Buffer.from(signaturePart, "base64url"),
  };
}

function parseObject(part: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(part, "base64url").toString());
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Looks up the project's published keys by id. Throws if they can't be loaded. */
function createKeyFinder(
  url: string,
  now: () => number,
): (keyId: string) => Promise<SigningKey | undefined> {
  let keys = new Map<string, SigningKey>();
  let loadedAt = Number.NEGATIVE_INFINITY;
  let loading: Promise<void> | null = null;

  async function load(): Promise<void> {
    keys = await fetchKeys(url);
    loadedAt = now();
  }

  return async (keyId) => {
    // An unknown id can be a new key, so it makes the loaded keys outdated sooner.
    const maxAge = keys.has(keyId) ? KEYS_MAX_AGE_MS : UNKNOWN_KEY_REFETCH_MS;
    if (now() - loadedAt >= maxAge) {
      loading ??= load().finally(() => {
        loading = null;
      });
      await loading;
    }
    return keys.get(keyId);
  };
}

async function fetchKeys(url: string): Promise<Map<string, SigningKey>> {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Loading the signing keys failed: HTTP ${response.status}`);
  const body = (await response.json()) as { readonly keys: readonly JsonWebKey[] };

  const keys = new Map<string, SigningKey>();
  for (const jwk of body.keys) {
    const algorithm = algorithmOf(jwk);
    // Keys of other kinds are skipped, so tokens signed with them are refused.
    if (algorithm && typeof jwk.kid === "string") {
      keys.set(jwk.kid, { algorithm, key: createPublicKey({ key: jwk, format: "jwk" }) });
    }
  }
  return keys;
}

function algorithmOf(jwk: JsonWebKey): Algorithm | null {
  if (jwk.kty === "EC" && jwk.crv === "P-256") return "ES256";
  if (jwk.kty === "RSA") return "RS256";
  return null;
}
