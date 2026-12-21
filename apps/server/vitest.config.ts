import { defineConfig } from "vitest/config";

// Loading Colyseus takes about a second, but several times that on a busy computer.
export default defineConfig({ test: { testTimeout: 30_000 } });
