import { expect, it } from "vitest";
import { createSavedAvatar } from "./avatar.ts";

const portraits = [{ id: "hearts" }, { id: "crown" }] as const;

function memory() {
  const saved = new Map<string, unknown>();
  return {
    saved,
    read: (key: string) => saved.get(key),
    write: (key: string, value: boolean | string) => void saved.set(key, value),
  };
}

it("starts with the first avatar and keeps the chosen one after a restart", () => {
  const storage = memory();
  expect(createSavedAvatar(storage).find(portraits, portraits[0]).id).toBe("hearts");
  createSavedAvatar(storage).save("crown");
  expect(createSavedAvatar(storage).find(portraits, portraits[0]).id).toBe("crown");
});

it("goes back to the first avatar when the saved one no longer exists or is broken", () => {
  const storage = memory();
  createSavedAvatar(storage).save("gone");
  expect(createSavedAvatar(storage).find(portraits, portraits[0]).id).toBe("hearts");
  for (const key of storage.saved.keys()) storage.saved.set(key, 7);
  expect(createSavedAvatar(storage).find(portraits, portraits[0]).id).toBe("hearts");
});

it("still works when nothing can be read or saved", () => {
  const broken = () => {
    throw new Error("no storage");
  };
  const avatar = createSavedAvatar({ read: broken, write: broken });
  avatar.save("crown");
  expect(avatar.find(portraits, portraits[0]).id).toBe("hearts");
});
