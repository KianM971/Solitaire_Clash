/**
 * TESTING ONLY: the guest login of Kian's Wi-Fi test server, until there are real accounts
 * (CLAUDE.md §3, Supabase). Anyone can be anyone, so the server refuses it in production.
 *
 * Every phone needs its own name: the server takes two players with the same name for one person.
 */

/** 1-20 letters, digits, `_` or `-`, as the test server wants it. */
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;

// Not saved: a new random name for every start of the app is fine for testing.
let name = `Player-${1000 + Math.floor(Math.random() * 9000)}`;

export function isGuestName(value: string): boolean {
  return NAME_PATTERN.test(value);
}

export function guestName(): string {
  return name;
}

/** Used from the next match on. */
export function setGuestName(value: string): void {
  if (!isGuestName(value)) throw new Error("Not a guest name");
  name = value;
}

export function guestToken(): string {
  return `guest:${name}`;
}
