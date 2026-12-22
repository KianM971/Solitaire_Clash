import { expect, it } from "vitest";
import { createFirstRun } from "./firstRun.ts";

it("is the first run only until it is finished, also after a restart", () => {
  const saved = new Map<string, unknown>();
  const storage = {
    read: (key: string) => saved.get(key),
    write: (key: string, value: boolean) => void saved.set(key, value),
  };
  const firstRun = createFirstRun(storage);
  expect(firstRun.isFirst()).toBe(true);
  firstRun.finish();
  expect(firstRun.isFirst()).toBe(false);
  expect(createFirstRun(storage).isFirst()).toBe(false);
});

it("does not trap the player on the welcome screen when nothing can be saved", () => {
  const broken = () => {
    throw new Error("no storage");
  };
  const firstRun = createFirstRun({ read: broken, write: broken });
  expect(firstRun.isFirst()).toBe(true);
  firstRun.finish();
  expect(firstRun.isFirst()).toBe(false);
});
