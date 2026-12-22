import { describe, expect, it } from "vitest";
import { createSettingsStore, type SettingsStorage } from "./settings.ts";

function memory(): SettingsStorage & { readonly saved: Map<string, unknown> } {
  const saved = new Map<string, unknown>();
  return {
    saved,
    read: (key) => saved.get(key),
    write: (key, value) => void saved.set(key, value),
  };
}

describe("settings", () => {
  it("has everything on at first", () => {
    expect(createSettingsStore(memory()).getState()).toMatchObject({ sound: true, haptics: true });
  });

  it("keeps a change after a restart, without touching the other setting", () => {
    const storage = memory();
    createSettingsStore(storage).getState().change("sound", false);
    expect(createSettingsStore(storage).getState()).toMatchObject({ sound: false, haptics: true });
    createSettingsStore(storage).getState().change("sound", true);
    expect(createSettingsStore(storage).getState().sound).toBe(true);
  });

  it("understands booleans that iOS hands back as numbers", () => {
    for (const [value, expected] of [
      [0, false],
      [1, true],
    ] as const) {
      const store = createSettingsStore({ read: () => value, write: () => {} });
      expect(store.getState().haptics).toBe(expected);
    }
  });

  it("still works when the storage does not", () => {
    const broken = () => {
      throw new Error("no storage");
    };
    const store = createSettingsStore({ read: broken, write: broken });
    store.getState().change("haptics", false);
    expect(store.getState()).toMatchObject({ sound: true, haptics: false });
  });
});
