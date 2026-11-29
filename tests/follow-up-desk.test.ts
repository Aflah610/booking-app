import { eq } from "drizzle-orm";
import { booking, caseHistory, sessionNote } from "@/db/schema";
import { beforeEach, describe, expect, it } from "vitest";
import type { BookingActor } from "@/features/bookings/bookings.service";
import type { DeskViewer } from "@/features/follow-up-desk/follow-up-desk.dto";
import { zonedToUtc } from "@/lib/time";
import { c, db, reset } from "./helpers";

beforeEach(reset);

const at = (local: string) => zonedToUtc(local, "Asia/Kolkata");
const desk: BookingActor = { mode: "staff" };
const everyDay = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startTime: "09:00", endTime: "17:00" }));
const v = (s: DeskViewer): DeskViewer => s;

async function setup() {
  const therapy = await c.catalog.create({}, { name: "Therapy", durationMin: 60 });
  const asha = await c.staff.create({}, { name: "Asha", email: "asha@firm.test", designation: "Psychologist" });
  const dev = await c.staff.create({}, { name: "Dev", email: "dev@firm.test", designation: "Psychologist" });
  const sana = await c.staff.create({}, { name: "Sana", email: "sana@firm.test", designation: "Consultation Coordinator" });
  const bde = await c.staff.create({}, { name: "Binu", email: "binu@firm.test", designation: "Sales Executive" });
  for (const s of [asha, dev]) {
    await c.staff.setServices({}, s.id, [therapy.id]);
    await c.schedules.setWeeklyHours({}, s.id, everyDay);
  }
  const book = (staffId: string, start: string, phone: string) =>
    c.bookings.create(desk, { serviceId: therapy.id, staffId, start: at(start), client: { name: "Ravi", phone }, useCredits: false }, { now: at("2026-09-01T08:00") }).then((r) => r.booking);
  const first = await book(asha.id, "2026-09-03T10:00", "98765 43210");
  await c.bookings.markStatus(desk, first.id, "completed");
  const ravi = first.clientId;
  const second = await book(dev.id, "2026-09-03T11:00", "98765 11111");
  await c.bookings.markStatus(desk, second.id, "completed");
  const meena = second.clientId;
  const ask = (by: DeskViewer, clientId: string, message = "Next week, evenings please", psychologistId = by.id) =>
    c.followUps.request(by, { clientId, psychologistId, suggestedOn: "2026-09-10", partOfDay: "evening", message }, at("2026-09-03T12:00"));
  return { asha, dev, sana, bde, book, ravi, meena, ask };
}

describe("asking the coordinators", () => {
  it("lets a psychologist open one follow-up per client, only for their own clients", async () => {
    const { asha, ravi, meena, ask } = await setup();
    const id = await ask(v(asha), ravi);
    expect((await c.followUps.get(v(asha), id)).status).toBe("new");
    await expect(ask(v(asha), ravi)).rejects.toMatchObject({ code: "conflict" });
    await expect(ask(v(asha), meena)).rejects.toMatchObject({ code: "forbidden" });
  });

  it("lets a coordinator open one for any psychologist, but keeps sales executives out", async () => {
    const { sana, bde, dev, meena, ask } = await setup();
    const id = await ask(v(sana), meena, "Client called asking for a slot", dev.id);
    expect((await c.followUps.get(v(sana), id)).psychologistId).toBe(dev.id);
    await expect(c.followUps.list(v(bde))).rejects.toMatchObject({ code: "forbidden" });
    await expect(ask(v(bde), meena, "hi", dev.id)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("who a psychologist can ask about", () => {
  it("lists only clients they have had a session with, not someone who has just booked", async () => {
    const { asha, ravi, ask } = await setup();
    const later = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const newcomer = (await c.bookings.create(desk, { serviceId: (await c.catalog.list())[0].id, staffId: asha.id, start: at(`${later}T10:00`), client: { name: "Nila", phone: "98765 22222" }, useCredits: false })).booking.clientId;
    const mine = (await c.followUps.clientsOf(asha.id)).map((r) => r.id);
    expect(mine).toContain(ravi);
    expect(mine).not.toContain(newcomer);
    await expect(ask(v(asha), newcomer)).rejects.toMatchObject({ code: "forbidden" });
  });
});

describe("completed-session eligibility", () => {
  it("rejects past but incomplete, failed, released, missed and cancelled attempts for psychologists and coordinators", async () => {
    const { asha, sana, book, ravi, ask } = await setup();
    for (const [i, patch] of [
      { status: "completed", paymentStatus: "failed" },
      { status: "completed", slotReleased: true }, { status: "no_show" },
      { status: "cancelled" }, { status: "completed", paymentStatus: "pending", source: "web" },
    ].entries()) {
      const b = await book(asha.id, `2026-09-${String(12+i).padStart(2, "0")}T10:00`, `987650000${i}`);
      await db.update(booking).set(patch as Partial<typeof booking.$inferInsert>).where(eq(booking.id, b.id));
      expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).not.toContain(b.clientId);
      expect((await c.followUps.clientsOf()).map(c => c.id)).not.toContain(b.clientId);
      await expect(ask(asha, b.clientId)).rejects.toMatchObject({ code: "forbidden" });
      await expect(ask(sana, b.clientId, "Please arrange next session", asha.id)).rejects.toMatchObject({ code: "forbidden" });
    }
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).toContain(ravi);
  });

  it("counts their current client who had sessions with a colleague, but not a new client with none", async () => {
    const { asha, dev, book } = await setup();
    const b = await book(dev.id, "2026-09-26T10:00", "9876500066");
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).not.toContain(b.clientId);
    await c.clients.assignTherapist({}, b.clientId, { staffId: asha.id });
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).toContain(b.clientId);
    const later = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
    const fresh = (await c.bookings.create(desk, { serviceId: (await c.catalog.list())[0].id, staffId: dev.id, start: at(`${later}T10:00`), client: { name: "Nila", phone: "98765 55555" }, useCredits: false })).booking.clientId;
    await c.clients.assignTherapist({}, fresh, { staffId: asha.id });
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).not.toContain(fresh);
  });

  it("counts their own client whose sessions were all before the app (no booking here at all)", async () => {
    const { asha, book } = await setup();
    const b = await book(asha.id, "2026-09-24T10:00", "9876500088");
    // Only the assignment is left: as for a client whose sessions were kept in the old system.
    await db.update(booking).set({ status: "cancelled" }).where(eq(booking.id, b.id));
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).not.toContain(b.clientId);
    await c.clients.assignTherapist({}, b.clientId, { staffId: asha.id });
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).toContain(b.clientId);
  });

  it("shows the coordinator the client's sessions done and what kind of session they have", async () => {
    const { asha, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi);
    const [item] = (await c.followUps.list(v(asha), { view: "open" })).filter((x) => x.id === id);
    expect(item.sessionsDone).toBeGreaterThanOrEqual(1);
    expect(item.lastService).toBeTruthy();
  });

  it("reschedules a follow-up to another day and says so in the thread", async () => {
    const { asha, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi);
    await c.followUps.reschedule(v(asha), id, { suggestedOn: "2026-09-14", partOfDay: "morning" }, at("2026-09-04T09:00"));
    const { request, messages } = await c.followUps.open(v(asha), id);
    expect(request).toMatchObject({ suggestedOn: "2026-09-14", partOfDay: "morning" });
    expect(messages.at(-1)?.body).toContain("Rescheduled");
  });

  it("filters follow-ups by the suggested day", async () => {
    const { asha, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi); // suggested for 2026-09-10
    const ids = async (from?: string, to?: string) => (await c.followUps.list(v(asha), { view: "all", suggestedFrom: from, suggestedTo: to })).map((x) => x.id);
    expect(await ids("2026-09-10", "2026-09-10")).toContain(id);
    expect(await ids("2026-09-11", "2026-09-17")).not.toContain(id);
    expect(await ids(undefined, "2026-09-09")).not.toContain(id);
  });

  it("counts a confirmed session that is over even if nobody pressed Completed", async () => {
    const { asha, book } = await setup();
    const b = await book(asha.id, "2026-09-25T10:00", "9876500077");
    expect((await c.followUps.clientsOf(asha.id)).map(c => c.id)).toContain(b.clientId);
  });

  it("counts signed past legacy sessions, but not drafts, future notes or notes attached to failed attempts", async () => {
    const { asha, book } = await setup();
    const b = await book(asha.id, "2026-09-20T10:00", "9876500099");
    // Only the note should make them eligible here, not the booking itself.
    await db.update(booking).set({ status: "cancelled" }).where(eq(booking.id, b.id));
    const [h] = await db.insert(caseHistory).values({ clientId: b.clientId }).returning();
    const [n] = await db.insert(sessionNote).values({ caseHistoryId: h.id, authorId: asha.id, number: 1, sessionAt: new Date("2026-09-20"), summary: "Synthetic legacy session" }).returning();
    const eligible = async () => (await c.followUps.clientsOf(asha.id)).some(c => c.id === b.clientId);
    expect(await eligible()).toBe(false);
    await db.update(sessionNote).set({ signedAt: new Date() }).where(eq(sessionNote.id, n.id));
    expect(await eligible()).toBe(true);
    await db.update(sessionNote).set({ sessionAt: new Date(Date.now()+86400000) }).where(eq(sessionNote.id, n.id));
    expect(await eligible()).toBe(false);
    await db.update(booking).set({ paymentStatus: "failed" }).where(eq(booking.id, b.id));
    await db.update(sessionNote).set({ bookingId: b.id, sessionAt: new Date("2026-09-20") }).where(eq(sessionNote.id, n.id));
    expect(await eligible()).toBe(false);
  });
});

describe("moving a client to another psychologist", () => {
  it("takes the open follow-up thread to the new psychologist", async () => {
    const { asha, dev, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi);
    await c.clients.assignTherapist({}, ravi, { staffId: asha.id });
    await c.clients.assignTherapist({}, ravi, { staffId: dev.id, reason: "Asha on leave" });
    expect((await c.followUps.get(v(dev), id)).psychologistId).toBe(dev.id);
    expect((await c.followUps.list(v(dev))).map((r) => r.id)).toContain(id);
    await expect(c.followUps.get(v(asha), id)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("talking it through", () => {
  it("shows a psychologist only their own threads; coordinators see every thread", async () => {
    const { asha, dev, sana, ravi, meena, ask } = await setup();
    const a = await ask(v(asha), ravi);
    await ask(v(dev), meena);
    expect((await c.followUps.list(v(asha))).map((r) => r.id)).toEqual([a]);
    expect(await c.followUps.list(v(sana))).toHaveLength(2);
    await expect(c.followUps.get(v(dev), a)).rejects.toMatchObject({ code: "not_found" });
  });

  it("keeps the messages in order and flags news for whoever hasn't read them", async () => {
    const { asha, sana, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi);
    expect(await c.followUps.countUnread(v(asha))).toBe(0);
    expect(await c.followUps.countUnread(v(sana))).toBe(1);

    await c.followUps.open(v(sana), id, at("2026-09-03T12:30"));
    expect(await c.followUps.countUnread(v(sana))).toBe(0);
    await c.followUps.post(v(sana), id, { body: "She can do Thursday 6 PM" }, at("2026-09-03T13:00"));
    expect(await c.followUps.countUnread(v(asha))).toBe(1);
    expect((await c.followUps.list(v(asha)))[0]).toMatchObject({ unread: true, lastMessage: "She can do Thursday 6 PM" });

    await c.followUps.post(v(asha), id, { body: "Thursday 6 PM is fine" }, at("2026-09-03T13:10"));
    const { messages } = await c.followUps.open(v(asha), id, at("2026-09-03T13:11"));
    expect(messages.map((m) => [m.authorName, m.body])).toEqual([
      ["Asha", "Next week, evenings please"],
      ["Sana", "She can do Thursday 6 PM"],
      ["Asha", "Thursday 6 PM is fine"],
    ]);
    expect(await c.followUps.countUnread(v(asha))).toBe(0);
    expect(await c.followUps.countUnread(v(sana))).toBe(1);
    await expect(c.followUps.post(v(asha), id, { body: "   " })).rejects.toThrow();
  });
});

describe("closing a follow-up", () => {
  it("lets only coordinators and managers change the status", async () => {
    const { asha, sana, ravi, ask } = await setup();
    const id = await ask(v(asha), ravi);
    await expect(c.followUps.setStatus(v(asha), id, { status: "contacting" })).rejects.toMatchObject({ code: "forbidden" });
    await c.followUps.setStatus(v(sana), id, { status: "waiting_psychologist" });
    expect((await c.followUps.get(v(asha), id)).status).toBe("waiting_psychologist");
    await c.followUps.setStatus(v(sana), id, { status: "declined" }, at("2026-09-04T10:00"));
    const closed = await c.followUps.get(v(sana), id);
    expect(closed.status).toBe("declined");
    expect(closed.closedAt).toEqual(at("2026-09-04T10:00"));
    expect(await c.followUps.list(v(sana))).toHaveLength(0);
    expect(await c.followUps.list(v(sana), { view: "closed" })).toHaveLength(1);
  });

  it("closes as booked when the client is booked with that psychologist, but not with someone else", async () => {
    const { asha, dev, ravi, ask, book } = await setup();
    const id = await ask(v(asha), ravi);
    await book(dev.id, "2026-09-09T10:00", "98765 43210");
    expect((await c.followUps.get(v(asha), id)).status).toBe("new");
    const session = await book(asha.id, "2026-09-10T16:00", "98765 43210");
    const done = await c.followUps.get(v(asha), id);
    expect(done).toMatchObject({ status: "booked", bookingId: session.id });
    // Closed, so the psychologist can ask about this client again later.
    await expect(ask(v(asha), ravi, "And the one after")).resolves.toBeTruthy();
  });
});
