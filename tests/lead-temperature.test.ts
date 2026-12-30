import { beforeEach, describe, expect, it } from "vitest";
import { c, reset } from "./helpers";

beforeEach(reset);

describe("lead temperature", () => {
  it("is set on the lead, filters the board and the list, survives a move, and can be cleared", async () => {
    const m = await c.staff.create({}, { name: "Akhila", email: "a@firm.test", accessRole: "manager" });
    const me = { id: m.id, accessRole: "manager" as const };
    const hot = await c.leads.add(me, { name: "Hot one", phone: "98765 43210" });
    await c.leads.add(me, { name: "Other", phone: "98765 43211" });
    expect(hot.temperature).toBeNull();
    const form = { status: "new", followUpOn: null, notes: null };
    await c.leads.update(me, hot.id, { ...form, temperature: "hot" });
    expect((await c.leads.list(me, { temperature: "hot" })).map((l) => l.clientName)).toEqual(["Hot one"]);
    const board = await c.leads.board(me, { temperature: "hot" });
    expect(board.find((x) => x.status === "new")).toMatchObject({ count: 1 });
    await c.leads.move(me, hot.id, "contacted", null);
    expect(await c.leads.get(me, hot.id)).toMatchObject({ status: "contacted", temperature: "hot" });
    await expect(c.leads.update(me, hot.id, { ...form, temperature: "boiling" })).rejects.toThrow();
    await c.leads.update(me, hot.id, { ...form, temperature: "" });
    expect((await c.leads.get(me, hot.id)).temperature).toBeNull();
  });
});
