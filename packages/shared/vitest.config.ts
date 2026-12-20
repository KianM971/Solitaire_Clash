import { defineConfig } from "vitest/config";

// The random-game tests take 1 to 2 seconds, but several times that on a busy computer.
export default defineConfig({ test: { testTimeout: 30_000 } });
