import { expect, test } from "vitest";
import { createRealDatabase } from "./test-real-database.ts";

test("only a throwaway database on this computer is used for tests", async () => {
  for (const url of [
    "postgresql://postgres:secret@db.abcdef.supabase.co:5432/clash_test",
    "postgresql://postgres:secret@localhost.example:5432/clash_test",
    "postgresql://postgres:secret@localhost:5432/postgres",
    "postgresql://postgres:secret@localhost:5432/clash_test_2",
    "postgresql://postgres:secret@localhost:5432/postgres?name=_test",
    "postgresql://postgres:secret@localhost:5432/clash_test?host=db.example",
    "clash_test",
  ]) {
    await expect(createRealDatabase(url)).rejects.toThrow("Only a local database");
  }
});
