import { DEFAULT_COSMETICS } from "@solitaire-clash/shared";
import { describe, expect, it, vi } from "vitest";
import { createCosmeticsStore } from "./cosmetics.ts";
import type { SettingsStorage } from "./settings.ts";

function memory(
  entries: Record<string, unknown> = {},
): SettingsStorage & { readonly saved: Map<string, unknown> } {
  const saved = new Map(Object.entries(entries));
  return {
    saved,
    read: (key) => saved.get(key),
    write: (key, value) => void saved.set(key, value),
  };
}

const CHOSEN = { cardFace: "face.ivory", cardBack: "back.felt", table: "table.burgundy" };

describe("equipped cosmetics", () => {
  it("starts with the defaults", () => {
    expect(createCosmeticsStore(memory()).getState().equipped).toEqual(DEFAULT_COSMETICS);
  });

  it("keeps what was equipped after a restart", () => {
    const storage = memory();
    createCosmeticsStore(storage).getState().setEquipped(CHOSEN);
    expect(createCosmeticsStore(storage).getState().equipped).toEqual(CHOSEN);
    createCosmeticsStore(storage).getState().setEquipped(DEFAULT_COSMETICS);
    expect(createCosmeticsStore(storage).getState().equipped).toEqual(DEFAULT_COSMETICS);
  });

  it("replaces only what it does not know", () => {
    const store = createCosmeticsStore(memory());
    store.getState().setEquipped({ ...CHOSEN, cardBack: "back.from-a-newer-server" });
    expect(store.getState().equipped).toEqual({
      ...CHOSEN,
      cardBack: DEFAULT_COSMETICS.cardBack,
    });
  });

  it("does not trust the storage", () => {
    const storage = memory({
      "solitaireclash.equipped.cardFace": 1,
      "solitaireclash.equipped.cardBack": "constructor",
      // A real item, but not a table.
      "solitaireclash.equipped.table": "back.felt",
    });
    expect(createCosmeticsStore(storage).getState().equipped).toEqual(DEFAULT_COSMETICS);
  });

  it("tells nobody when nothing changed, so the board does not render again", () => {
    const store = createCosmeticsStore(memory());
    store.getState().setEquipped(CHOSEN);
    const listener = vi.fn();
    store.subscribe(listener);
    store.getState().setEquipped({ ...CHOSEN });
    expect(listener).not.toHaveBeenCalled();
  });

  it("still works when the storage does not", () => {
    const broken = () => {
      throw new Error("no storage");
    };
    const store = createCosmeticsStore({ read: broken, write: broken });
    expect(store.getState().equipped).toEqual(DEFAULT_COSMETICS);
    store.getState().setEquipped(CHOSEN);
    expect(store.getState().equipped).toEqual(CHOSEN);
  });
});
