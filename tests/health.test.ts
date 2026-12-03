import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { db } from "./helpers";
import { createHealthRepository } from "@/features/health/health.repository";

function journal(when: number) {
  const dir = mkdtempSync(path.join(tmpdir(), "journal-"));
  mkdirSync(path.join(dir, "meta"));
  writeFileSync(path.join(dir, "meta", "_journal.json"), JSON.stringify({ entries: [{ when: 1 }, { when }] }));
  return dir;
}

describe("health: migrations", () => {
  it("is up to date with the migrations this build ships", async () => {
    expect(await createHealthRepository(db).migrationsApplied()).toBe(true);
  });

  it("reports a build whose newest migration was not applied", async () => {
    expect(await createHealthRepository(db, journal(Date.now() + 86_400_000)).migrationsApplied()).toBe(false);
  });

  it("can't tell (null) when the migrations folder isn't shipped", async () => {
    expect(await createHealthRepository(db, path.join(tmpdir(), "no-such-folder")).migrationsApplied()).toBeNull();
  });
});
