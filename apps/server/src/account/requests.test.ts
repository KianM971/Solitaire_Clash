import { expect, test } from "vitest";
import { parseBuyProduct, parseEquip } from "./requests.ts";

test("ids of up to 100 plain characters are accepted", () => {
  for (const id of ["m1abc-0f3k-9zz", "device 1", "x".repeat(100)]) {
    expect(parseBuyProduct({ purchaseId: id, productId: "back.felt" })).toEqual({
      purchaseId: id,
      productId: "back.felt",
    });
  }
});

test.each(["", "x".repeat(101), "a\0", "a\n", "\ud800", "é"])(
  "an id that the database could refuse or mix up is not accepted: %j",
  (id) => {
    expect(parseBuyProduct({ purchaseId: id, productId: "back.felt" })).toBeNull();
    expect(parseBuyProduct({ purchaseId: "p", productId: id })).toBeNull();
    expect(parseEquip({ slot: "cardBack", itemId: id })).toBeNull();
  },
);
