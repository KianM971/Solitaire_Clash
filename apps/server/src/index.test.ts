import { expect, test } from "vitest";

test("package entry point loads", async () => {
  await expect(import("./index.ts")).resolves.toBeDefined();
});

test("shared package resolves through the workspace", async () => {
  await expect(import("@solitaire-clash/shared")).resolves.toBeDefined();
});
