/** DEVELOPMENT ONLY: starts the server with guest login, artificial deals and no database. */
import { createGameServer } from "./index.ts";
import { readMatchConfig } from "./match/config.ts";
import { createDevServices } from "./match/dev-services.ts";

const port = Number(process.env.PORT ?? 2567);
await createGameServer(createDevServices(), readMatchConfig(process.env)).listen(port);
console.log(`DEVELOPMENT game server listening on port ${port}`);
