import { expect, it } from "vitest";
import { guestName, guestToken, isGuestName, setGuestName } from "./guestLogin.ts";

it("starts with a valid name and uses the one the player picks", () => {
  expect(isGuestName(guestName())).toBe(true);
  setGuestName("Kim_2");
  expect(guestToken()).toBe("guest:Kim_2");
});

it("refuses names the server would refuse", () => {
  for (const name of ["", "two words", "J\u00f6rg", "x".repeat(21)]) {
    expect(isGuestName(name)).toBe(false);
    expect(() => setGuestName(name)).toThrow();
  }
});
