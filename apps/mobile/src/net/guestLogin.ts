/**
 * TESTING ONLY: the guest login of Kian's Wi-Fi test server, until there are real accounts
 * (CLAUDE.md §3, Supabase). Anyone can be anyone, so the server refuses it in production.
 *
 * Every phone needs its own name: the server takes two players with the same name for one person.
 */
import type { SettingsStorage } from "../lib/settings.ts";

/** 1-20 letters, digits, `_` or `-`, as the test server wants it. */
const NAME_PATTERN = /^[A-Za-z0-9_-]{1,20}$/;

const STORAGE_KEY = "solitaireclash.guestName";

let name = `Player-${1000 + Math.floor(Math.random() * 9000)}`;
let storage: SettingsStorage | null = null;
const listeners = new Set<() => void>();

/**
 * Keeps the name on the phone from now on, because the coins and items of a guest belong to it.
 * Call it once, before anything connects.
 */
export function keepGuestName(phone: SettingsStorage): void {
  storage = phone;
  try {
    const saved = phone.read(STORAGE_KEY);
    if (typeof saved === "string" && isGuestName(saved)) name = saved;
    else phone.write(STORAGE_KEY, name);
  } catch {
    // Not saved: the next start of the app is a new guest.
  }
}

export function isGuestName(value: string): boolean {
  return NAME_PATTERN.test(value);
}

export function guestName(): string {
  return name;
}

/** Used from the next match on. The account changes to the new name at once. */
export function setGuestName(value: string): void {
  if (!isGuestName(value)) throw new Error("Not a guest name");
  if (value === name) return;
  name = value;
  try {
    storage?.write(STORAGE_KEY, name);
  } catch {
    // Not saved, but it still counts until the app closes.
  }
  for (const listener of [...listeners]) listener();
}

/** Returns a function that removes the listener. */
export function onGuestNameChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function guestToken(): string {
  return `guest:${name}`;
}
