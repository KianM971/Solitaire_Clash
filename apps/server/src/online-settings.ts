/** Reads what the online server needs from the environment. No error here ever shows a value. */
import { type DatabaseSettings, readDatabaseSettings, SettingsError } from "@solitaire-clash/db";
import { type MatchConfig, readMatchConfig } from "./match/config.ts";
import { projectOrigin } from "./players/login.ts";
import { createSupabaseAuth, type SupabaseSettings } from "./players/supabase-auth.ts";

type Environment = Readonly<Record<string, string | undefined>>;

export interface OnlineSettings {
  readonly database: DatabaseSettings;
  readonly supabase: SupabaseSettings;
  readonly match: MatchConfig;
  readonly port: number;
}

/** Throws a `SettingsError` that lists everything that is missing or wrong at once. */
export function readOnlineSettings(env: Environment): OnlineSettings {
  const problems: string[] = [];
  const database = readDatabase(env, problems);
  const supabase = readSupabase(env, problems);
  if (database !== null && supabase !== null && !isSameProject(database, supabase)) {
    problems.push("DATABASE_URL and SUPABASE_URL belong to different Supabase projects");
  }
  // One at a time, because this stops at the first problem.
  for (const [name, value] of Object.entries(env)) {
    try {
      readMatchConfig({ [name]: value });
    } catch (error) {
      problems.push((error as Error).message);
    }
  }
  const port = Number(env.PORT || 2567);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    problems.push("PORT must be a whole number from 0 to 65535");
  }
  if (database === null || supabase === null || problems.length > 0) {
    throw new SettingsError(problems);
  }
  return { database, supabase, match: readMatchConfig(env), port };
}

function readDatabase(env: Environment, problems: string[]): DatabaseSettings | null {
  try {
    return readDatabaseSettings(env);
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error;
    problems.push(...error.problems);
    return null;
  }
}

function readSupabase(env: Environment, problems: string[]): SupabaseSettings | null {
  const projectUrl = env.SUPABASE_URL ?? "";
  const secretKey = env.SUPABASE_SECRET_KEY ?? "";
  const before = problems.length;
  if (projectUrl === "") problems.push("SUPABASE_URL is missing");
  else {
    try {
      projectOrigin(projectUrl);
    } catch {
      problems.push("SUPABASE_URL is malformed. It must look like https://<project>.supabase.co");
    }
  }
  if (secretKey === "") problems.push("SUPABASE_SECRET_KEY is missing");
  else {
    try {
      createSupabaseAuth({ projectUrl: "http://localhost", secretKey }); // Only checks the key.
    } catch (error) {
      problems.push(`SUPABASE_SECRET_KEY: ${(error as Error).message}`);
    }
  }
  return problems.length > before ? null : { projectUrl, secretKey };
}

/**
 * With the database of another project, every login would be refused for no visible reason. Both
 * kinds of connection strings contain the project's id. Other addresses cannot be compared.
 */
function isSameProject({ connectionString }: DatabaseSettings, { projectUrl }: SupabaseSettings) {
  const project = /^([a-z0-9]+)\.supabase\.co$/.exec(new URL(projectUrl).hostname)?.[1];
  const { hostname, username } = new URL(connectionString);
  const isSupabase = /\.supabase\.(co|com)$/.test(hostname);
  return (
    project === undefined ||
    !isSupabase ||
    hostname === `db.${project}.supabase.co` ||
    username === `postgres.${project}`
  );
}
