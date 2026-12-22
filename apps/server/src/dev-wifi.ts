/**
 * DEVELOPMENT ONLY: a game server for phones on the same Wi-Fi, with guest login, verified deals
 * from a small local pool and no database. Start it with `pnpm server:wifi`.
 */
import { createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { createGameServer } from "./index.ts";
import { findLanAddresses } from "./lan-address.ts";
import { readMatchConfig } from "./match/config.ts";
import { readDevPoolSeeds } from "./match/dev-pool.ts";
import { createDevDeals, createDevEconomy, createDevGuestLogin } from "./match/dev-services.ts";
import { MemoryMatchStore } from "./match/services.ts";

const POOL_FILE = new URL("../../../packages/solver/pools/dev-draw-1.jsonl", import.meta.url);
const ALL_IPV4 = "0.0.0.0";

try {
  await start();
} catch (error) {
  // Only the message: a stack trace does not help the person who starts this.
  console.error(`\nThe server did not start. ${error instanceof Error ? error.message : error}\n`);
  process.exit(1);
}

async function start(): Promise<void> {
  // First, because this refuses to run in production.
  const authenticate = createDevGuestLogin();
  const deals = createDevDeals(readDevPoolSeeds(POOL_FILE));
  const config = readMatchConfig(process.env);
  const port = readPort();
  // Windows lets us share a port with a server on all IPv6 addresses, such as `pnpm dev`, and the
  // phones could then reach the wrong one. So check those too ("undefined" includes IPv6).
  await checkPort(port, undefined);
  await checkPort(port, ALL_IPV4);

  const services = {
    authenticate,
    deals,
    store: new MemoryMatchStore(),
    economy: createDevEconomy(),
  };
  const server = createGameServer(services, config);
  server.onShutdown(() => console.log("The test server has stopped."));
  await server.listen(port, ALL_IPV4);
  printInstructions(port);
}

function readPort(): number {
  const port = Number(process.env.PORT ?? 2567);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error("PORT must be a whole number from 1 to 65535.");
  }
  return port;
}

/** Colyseus never reports a port that cannot be used: `listen` would wait forever. */
function checkPort(port: number, host: string | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "EADDRINUSE"
          ? new Error(
              `Port ${port} is already in use. The server may already be running in another window: stop it there with Ctrl+C.`,
            )
          : new Error(`Port ${port} cannot be used (${error.code}).`),
      );
    });
    probe.listen(port, host, () => probe.close(() => resolve()));
  });
}

function printInstructions(port: number): void {
  const [address, ...others] = findLanAddresses(networkInterfaces()).map(
    (ip) => `http://${ip}:${port}`,
  );
  const lines = [
    "",
    "The TEST server is running. It is for testing only, not for real players.",
    "",
  ];
  if (address === undefined) {
    lines.push(
      "No network address was found, so phones cannot reach this computer.",
      "Connect it to your Wi-Fi, then stop this server and start it again.",
    );
  } else {
    lines.push(
      `Address for the phones:  ${address}`,
      `Test it:                 open ${address}/health in the phone's browser.`,
      '                         It works if you see {"status":"ok"}.',
      "",
      "The phones must be on the same Wi-Fi as this computer. If the test does not work, check",
      "that this computer's firewall allows Node.js.",
    );
    if (others.length > 0) {
      lines.push("If that address does not work, try:", ...others.map((other) => `  ${other}`));
    }
  }
  lines.push("", "To stop the server, press Ctrl+C.", "");
  console.log(lines.join("\n"));
}
