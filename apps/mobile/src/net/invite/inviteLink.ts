/**
 * Invite codes and links. OPEN DECISION: neither the code format nor the link format is in the
 * contract. Everything about them lives in this file, so changing them is one edit.
 *
 * Placeholder link: `solitaireclash://invite/<code>` (the app scheme from app.json, which Expo Router
 * maps to src/app/invite/[code].tsx). Universal links (https://…) come later, with an EAS
 * development build and the server hosting apple-app-site-association.
 */

export const APP_SCHEME = "solitaireclash";
export const INVITE_PATH = "invite";

/** Placeholder code format: 4–32 letters, digits, `-` or `_`. Case is kept. */
const CODE_PATTERN = /^[A-Za-z0-9_-]{4,32}$/;

export function isInviteCode(value: string): boolean {
  return CODE_PATTERN.test(value);
}

export function buildInviteLink(code: string): string {
  if (!isInviteCode(code)) throw new Error(`Not an invite code: ${code}`);
  return `${APP_SCHEME}://${INVITE_PATH}/${code}`;
}

/**
 * Reads the invite code from a link, or null if it is not an invite link. Accepts:
 * - `solitaireclash://invite/<code>` (and `solitaireclash:///invite/<code>`),
 * - Expo Go development links, `exp://<host>/--/invite/<code>`.
 * A trailing slash, a query string and a fragment are ignored.
 */
export function parseInviteUrl(url: string): string | null {
  const trimmed = url.trim();
  const schemeEnd = trimmed.indexOf("://");
  if (schemeEnd < 0) return null;
  const scheme = trimmed.slice(0, schemeEnd).toLowerCase();
  const rest = trimmed.slice(schemeEnd + 3).split(/[?#]/)[0] ?? "";

  let path: string;
  if (scheme === APP_SCHEME) {
    path = rest;
  } else if (scheme === "exp" || scheme === "exps") {
    const marker = rest.indexOf("/--/");
    if (marker < 0) return null;
    path = rest.slice(marker + 4);
  } else {
    return null;
  }

  const segments = path.split("/").filter((segment) => segment !== "");
  if (segments.length !== 2 || segments[0] !== INVITE_PATH) return null;
  // Codes need no escaping, so a `%` means it is not a code.
  const code = segments[1] ?? "";
  return isInviteCode(code) ? code : null;
}
