import type { Database } from "@solitaire-clash/db";
import { parsePool } from "@solitaire-clash/solver";
import { addDeals } from "./deals.ts";

/**
 * Loads the text of a pool file into `deals` and returns what to tell the person who does it. Can
 * run again with the same or a longer file: deals that are there keep their number of uses.
 */
export async function importPool(db: Database, text: string): Promise<string> {
  const records = parsePool(text);
  if (records.length === 0) throw new Error("The pool file has no deals");
  const added = await addDeals(db, records);
  return `Added ${added} new deals. ${records.length - added} were already there.`;
}
