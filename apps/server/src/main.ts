/** Starts the server in production. Must never import development services. */
import { createGameServer } from "./index.ts";
import { readMatchConfig } from "./match/config.ts";
import { requireServices } from "./match/services.ts";

// TODO: connect the verified deal pool, the real login check, the database and the economy. Until
// then `requireServices` stops the server from starting.
const services = requireServices({});

const port = Number(process.env.PORT ?? 2567);
await createGameServer(services, readMatchConfig(process.env)).listen(port);
console.log(`Game server listening on port ${port}`);
