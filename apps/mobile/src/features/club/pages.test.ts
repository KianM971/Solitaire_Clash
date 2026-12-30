import { describe, expect, it } from "vitest";
import { previousPage, tabFor } from "./pages";

describe("Club navigation", () => {
  it.each(["Power-ups", "Designs", "coins", "gems"] as const)(
    "keeps Shop highlighted on %s and goes back through Shop",
    (page) => {
      expect(tabFor(page)).toBe("Shop");
      expect(previousPage(page)).toBe("Shop");
      expect(previousPage(previousPage(page))).toBe("Play");
    },
  );
  it("returns from the daily deal to Quests", () => {
    expect(tabFor("Daily")).toBe("Quests");
    expect(previousPage("Daily")).toBe("Quests");
  });
  it.each(["Shop", "Quests", "Vault", "Social"] as const)("returns to Play from %s", (tab) => {
    expect(tabFor(tab)).toBe(tab);
    expect(previousPage(tab)).toBe("Play");
  });
});
