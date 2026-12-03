import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "drizzle-orm";
import type { Db } from "@/db";

export function createHealthRepository(db: Db, migrationsDir = path.join(process.cwd(), "drizzle")) {
  return {
    async databaseReachable(): Promise<boolean> {
      try {
        await db.execute(sql`select 1`);
        return true;
      } catch {
        return false;
      }
    },

    /**
     * Whether the newest migration shipped with this build has been applied, so a deploy whose migration failed is not
     * reported healthy (the deploy script then switches back to the previous version). Null when it can't be told,
     * for example on a host that doesn't ship the migrations folder.
     */
    async migrationsApplied(): Promise<boolean | null> {
      let newest: number;
      try {
        const journal = JSON.parse(await readFile(path.join(migrationsDir, "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
        newest = Math.max(...journal.entries.map((e) => e.when));
      } catch {
        return null;
      }
      try {
        const rows = await db.execute(sql`select coalesce(max(created_at), 0)::bigint as applied from drizzle.__drizzle_migrations`);
        return Number((rows.rows[0] as { applied: string | number }).applied) >= newest;
      } catch {
        return null;
      }
    },
  };
}
