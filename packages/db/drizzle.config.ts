import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema.ts",
  out: "./migrations",
  // Must match `databaseOptions` in src/client.ts.
  casing: "snake_case",
  // Only "migrate" connects to a database. "generate" works without DATABASE_URL.
  dbCredentials: { url: process.env.DATABASE_URL ?? "" },
});
