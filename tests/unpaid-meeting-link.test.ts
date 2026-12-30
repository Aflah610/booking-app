import { beforeEach, describe, expect, it } from "vitest";
import { db, reset } from "./helpers";
import { createContainer } from "@/features/container";
import type { BookingActor } from "@/features/bookings/bookings.service";
import type { CalendarProvider } from "@/features/calendar/provider";
import type { OutgoingMessage } from "@/features/workflows/workflows.dto";
import { zonedToUtc } from "@/lib/time";
import { GET as join } from "@/app/join/[id]/route";

const SECRET = "u".repeat(40);
const at = (local: string) => zonedToUtc(local, "Asia/Kolkata");
const t0 = at("2026-10-15T08:00");
const desk: BookingActor = { mode: "staff" };
const sent: OutgoingMessage[] = [];
const send = async (m: OutgoingMessage) => void sent.push(m) as never;
let created = 0;
const google: CalendarProvider = {
  id: "google",
  configured: () => true,
  authUrl: (state) => `https://accounts.example/auth?state=${state}`,
  exchangeCode: async () => ({ refreshToken: "r", accessToken: "a", accessExpiresAt: t0.getTime() + 3600_000, accountEmail: "asha@gmail.test" }),
  refresh: async () => ({ accessToken: "a", accessExpiresAt: t0.getTime() + 7 * 3600_000 }),
  revoke: async () => undefined,
  listBusy: async () => [],
  upsertEvent: async (_t, _c, id) => ({ eventId: id ?? `evt_${++created}`, meetUrl: "https://meet.google.com/room" }),
  deleteEvent: async () => undefined,
};
const c = createContainer(db, { manageSecret: SECRET, appUrl: "https://book.example.com", calendarProvider: google, senders: { email: send, whatsapp: send, webhook: send } });

async function setup() {
  await c.settings.update({}, { ...(await c.settings.get()), meetEnabled: true });
  const svc = await c.catalog.create({}, { name: "Therapy", durationMin: 60, meetingType: "google_meet", priceDisplay: "1000" });
  const asha = await c.staff.create({}, { name: "Asha", email: "asha@firm.test" });
  await c.staff.setServices({}, asha.id, [svc.id]);
  await c.schedules.setWeeklyHours({}, asha.id, [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, startTime: "09:00", endTime: "17:00" })));
  await c.calendar.completeConnect("x", new URL(c.calendar.connectUrl(asha.id, t0)).searchParams.get("state")!, t0);
  const { booking } = await c.bookings.create(desk, { serviceId: svc.id, staffId: asha.id, start: at("2026-10-19T10:00"), client: { name: "Ravi", phone: "98765 43210", email: "ravi@example.com", whatsappOptIn: true } }, { now: t0 });
  return booking;
}
const open = (id: string) => join(new Request(`http://localhost/join/${id}?t=${encodeURIComponent(c.bookings.manageToken(id)!)}`), { params: Promise.resolve({ id }) });
const pay = (id: string) => c.payments.recordManual({}, id, { status: "paid", amountPaise: 100000, method: "UPI" }, t0);

beforeEach(async () => {
  await reset();
  sent.length = 0;
  created = 0;
  (globalThis as unknown as { container?: typeof c }).container = c;
});

describe("meeting links wait for the payment", () => {
  it("makes no calendar event (so no Google invite) until the session is paid", async () => {
    const b = await setup();
    expect(b.paymentStatus).toBe("pending");
    await c.calendar.processDue(t0);
    expect(created).toBe(0);
    await pay(b.id);
    await c.calendar.processDue(t0);
    expect(created).toBe(1);
    expect((await c.bookings.get(b.id)).meetingUrl).toBe("https://meet.google.com/room");
  });

  it("makes it when staff simply mark the booking paid", async () => {
    const b = await setup();
    await c.calendar.processDue(t0);
    await c.bookings.setPayment({}, b.id, "paid");
    await c.calendar.processDue(new Date());
    expect((await c.bookings.get(b.id)).meetingUrl).toBe("https://meet.google.com/room");
  });

  it("keeps the client's join page shut, even with a pasted link, and opens it once paid", async () => {
    const b = await setup();
    await c.bookings.setMeeting({}, b.id, { action: "manual", url: "https://zoom.us/j/1" }, { now: t0 });
    const shut = await open(b.id);
    expect(shut.status).toBe(200);
    const text = await shut.text();
    expect(text).toContain("Payment pending");
    expect(text).not.toContain("zoom.us");
    await pay(b.id);
    expect((await open(b.id)).headers.get("location")).toBe("https://zoom.us/j/1");
  });

  it("does not send join-link reminders for an unpaid session, and leaves the link out of other emails", async () => {
    const wa = { channel: "whatsapp" as const, templateName: "session_reminder_join", language: "en", params: ["{{client_name}}", "{{meeting_link}}"] };
    await c.workflows.create({}, { name: "3 hours", trigger: "appointment_start", timing: "before", offsetMin: 180, action: wa });
    await c.workflows.create({}, { name: "Moved", trigger: "rescheduled", action: { channel: "email", recipient: "client", subject: "Moved", body: "Join: {{meeting_link}}" } });
    const b = await setup();
    const moved = await c.bookings.reschedule(desk, b.id, { start: at("2026-10-20T10:00") }, { now: t0 });
    await c.workflows.processDue({ now: t0 });
    expect(sent.map((m) => m.channel === "email" && m.body)).toEqual(["Join: "]);
    await c.workflows.processDue({ now: at("2026-10-20T07:00") });
    expect(sent.filter((m) => m.channel === "whatsapp")).toHaveLength(0);
    expect(moved.paymentStatus).toBe("pending");
  });

  it("sends the join-link reminder once paid", async () => {
    await c.workflows.create({}, { name: "3 hours", trigger: "appointment_start", timing: "before", offsetMin: 180, action: { channel: "whatsapp", templateName: "session_reminder_join", language: "en", params: ["{{meeting_link}}"] } });
    const b = await setup();
    await pay(b.id);
    await c.workflows.processDue({ now: at("2026-10-19T07:00") });
    const msg = sent.find((m) => m.channel === "whatsapp");
    expect(msg?.channel === "whatsapp" && msg.params[0]).toContain(`/join/${b.id}?t=`);
  });
});
