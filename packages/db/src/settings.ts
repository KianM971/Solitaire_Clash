/** Reads the settings of the database from the environment. No error here ever shows a value. */
import { X509Certificate } from "node:crypto";

export interface DatabaseSettings {
  /** SECRET: contains the password. */
  readonly connectionString: string;
  /** Who must have signed the certificate of the database. Missing only for a local database. */
  readonly caCertificate?: string;
}

/** Lists everything that is wrong with the settings, by name and never with a value. */
export class SettingsError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(["These settings are missing or wrong:", ...problems].join("\n- "));
    this.name = "SettingsError";
    this.problems = problems;
  }
}

/** Supabase's transaction pooler. It has no prepared statements, which the driver uses. */
const TRANSACTION_POOLER_PORT = "6543";

/** Reads DATABASE_URL and DATABASE_CA_CERT. Throws a `SettingsError` with all problems at once. */
export function readDatabaseSettings(
  env: Readonly<Record<string, string | undefined>>,
): DatabaseSettings {
  const connectionString = env.DATABASE_URL ?? "";
  const certificate = env.DATABASE_CA_CERT ?? "";
  const problems: string[] = [];

  const urlProblem = findUrlProblem(connectionString);
  if (urlProblem !== null) problems.push(`DATABASE_URL ${urlProblem}`);

  let caCertificate: string | undefined;
  if (certificate !== "") {
    caCertificate = Buffer.from(certificate, "base64").toString();
    if (!isCertificate(caCertificate)) {
      problems.push("DATABASE_CA_CERT is not a certificate file in base64");
    }
  } else if (urlProblem !== null || !isLocalDatabase(connectionString)) {
    problems.push("DATABASE_CA_CERT is missing");
  }

  if (problems.length > 0) throw new SettingsError(problems);
  return { connectionString, caCertificate };
}

function findUrlProblem(text: string): string | null {
  if (text === "") return "is missing";
  if (/:\[[^\]]*\]@/.test(text)) return "still has the placeholder instead of the password";
  const malformed =
    "is malformed. It must look like postgresql://user:password@host:5432/postgres, and special " +
    "characters in the password must be percent-encoded";
  if (!URL.canParse(text)) return malformed;
  const { protocol, hostname, port, username, password } = new URL(text);
  if (!/^postgres(ql)?:$/.test(protocol)) return malformed;
  if (hostname === "" || username === "" || password === "") return malformed;
  if (new URL(text).searchParams.has("host")) return malformed; // See `isLocalDatabase`.
  if (port === TRANSACTION_POOLER_PORT) {
    return "is for the transaction pooler (port 6543). Use the session pooler (port 5432)";
  }
  return null;
}

/** Whether the database runs on this computer, where nobody can listen to the connection. */
export function isLocalDatabase(connectionString: string): boolean {
  if (!URL.canParse(connectionString)) return false;
  const { hostname, searchParams } = new URL(connectionString);
  // The driver would connect to a host that is named there, and not to the usual one.
  if (searchParams.has("host")) return false;
  return ["localhost", "127.0.0.1", "[::1]"].includes(hostname);
}

function isCertificate(text: string): boolean {
  try {
    new X509Certificate(text);
    return true;
  } catch {
    return false;
  }
}
