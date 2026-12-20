import { defineConfig } from "vitest/config";

// The random-game and solver tests take seconds, and several times that on a busy computer.
export default defineConfig({ test: { testTimeout: 60_000 } });
