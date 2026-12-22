import { expect, test } from "vitest";
import { createDevDeals } from "./dev-services.ts";

test("a deal that is excluded is never picked, and without another one there is an error", async () => {
  const deals = createDevDeals(["a", "b", "c"]);
  for (let round = 0; round < 20; round++) {
    const used: string[] = [];
    for (let count = 0; count < 3; count++) used.push((await deals.take(used)).dealId);
    expect(new Set(used).size).toBe(3);
    await expect(deals.take(used)).rejects.toThrow("No unused deal");
  }
});
