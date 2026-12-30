import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { c, db, reset } from "./helpers";

beforeEach(reset);
const add = (name: string, phone: string) => c.clients.create({}, { name, phone });

describe("changing a client's mobile number", () => {
  it("saves the new number, drops the old unreadable one, and keeps numbers out of the audit log", async () => {
    const a = await add("Ravi", "98765 43210");
    await db.execute(sql`update client set phone_as_entered = '0000' where id = ${a.id}`);
    const after = await c.clients.changePhone({}, a.id, { phone: "+91 91234 56789" });
    expect(after).toMatchObject({ phoneE164: "+919123456789", phoneAsEntered: null, name: "Ravi" });
    const log = await db.execute(sql`select details::text as d from audit_log where action = 'change_phone'`);
    expect(log.rows).toHaveLength(1);
    expect(JSON.stringify(log.rows)).not.toContain("9123456789");
  });

  it("refuses a bad number, the same number, and one that belongs to someone else (also in the Bin)", async () => {
    const a = await add("Ravi", "98765 43210");
    const b = await add("Meera", "91234 56789");
    await expect(c.clients.changePhone({}, a.id, { phone: "12" })).rejects.toThrow();
    await expect(c.clients.changePhone({}, a.id, { phone: "98765 43210" })).rejects.toMatchObject({ code: "invalid" });
    await expect(c.clients.changePhone({}, a.id, { phone: "91234 56789" })).rejects.toMatchObject({ code: "conflict" });
    await c.clients.remove({}, b.id);
    await expect(c.clients.changePhone({}, a.id, { phone: "91234 56789" })).rejects.toThrow(/in the Bin/);
  });
});

describe("clients per psychologist", () => {
  it("counts each psychologist's current clients and those with none, matching the filtered list", async () => {
    const asha = await c.staff.create({}, { name: "Asha", email: "asha@firm.test" });
    const dev = await c.staff.create({}, { name: "Dev", email: "dev@firm.test" });
    const staff = { staffId: asha.id };
    const [one, two] = [await c.clients.create(staff, { name: "One", phone: "98765 43210" }), await c.clients.create(staff, { name: "Two", phone: "98765 43211" })];
    await c.clients.create(staff, { name: "Three", phone: "98765 43212" });
    await c.clients.assignTherapist({}, one.id, { staffId: asha.id });
    await c.clients.assignTherapist({}, two.id, { staffId: asha.id });
    await c.clients.assignTherapist({}, two.id, { staffId: dev.id, reason: "moved" });
    const counts = Object.fromEntries((await c.clients.therapistCounts()).map((r) => [r.name ?? "none", r.clients]));
    expect(counts).toEqual({ Asha: 1, Dev: 1, none: 1 });
    expect((await c.clients.directory({ therapist: dev.id })).map((r) => r.name)).toEqual(["Two"]);
  });
});
