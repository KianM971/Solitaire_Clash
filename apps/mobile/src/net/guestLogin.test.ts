import { afterEach, expect, it, vi } from "vitest";

// A new copy for each test, like a new start of the app.
const start = async () => {
  vi.resetModules();
  return import("./guestLogin.ts");
};
afterEach(() => vi.resetModules());

it("starts with a valid name and uses the one the player picks", async () => {
  const { guestName, guestToken, isGuestName, setGuestName } = await start();
  expect(isGuestName(guestName())).toBe(true);
  setGuestName("Kim_2");
  expect(guestToken()).toBe("guest:Kim_2");
});

it("refuses names the server would refuse", async () => {
  const { isGuestName, setGuestName } = await start();
  for (const name of ["", "two words", "J\u00f6rg", "x".repeat(21)]) {
    expect(isGuestName(name)).toBe(false);
    expect(() => setGuestName(name)).toThrow();
  }
});

it("keeps the name on the phone, also the random first one", async () => {
  const saved = new Map<string, unknown>();
  const phone = {
    read: (key: string) => saved.get(key),
    write: (key: string, value: unknown) => void saved.set(key, value),
  };
  const first = await start();
  first.keepGuestName(phone);
  const second = await start();
  second.keepGuestName(phone);
  expect(second.guestName()).toBe(first.guestName());
  second.setGuestName("Kim_2");
  const third = await start();
  third.keepGuestName(phone);
  expect(third.guestName()).toBe("Kim_2");
});

it("does not trust the phone's storage", async () => {
  const broken = () => {
    throw new Error("no storage");
  };
  for (const phone of [
    { read: () => "two words", write: () => {} },
    { read: broken, write: broken },
  ]) {
    const { guestName, isGuestName, keepGuestName, setGuestName } = await start();
    keepGuestName(phone);
    expect(isGuestName(guestName())).toBe(true);
    setGuestName("Kim");
    expect(guestName()).toBe("Kim");
  }
});

it("tells the account about a new name, but not about the same one", async () => {
  const { onGuestNameChange, setGuestName } = await start();
  const listener = vi.fn();
  const stop = onGuestNameChange(listener);
  setGuestName("Kim");
  setGuestName("Kim");
  expect(listener).toHaveBeenCalledTimes(1);
  stop();
  setGuestName("Alex");
  expect(listener).toHaveBeenCalledTimes(1);
});
