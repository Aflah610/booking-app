import { beforeEach, describe, expect, it } from "vitest";
import { alertError, describeError, resetAlerts, shouldAlert } from "@/lib/error-alerts";
import type { OutgoingMessage } from "@/features/workflows/workflows.dto";

beforeEach(resetAlerts);

describe("error alerts", () => {
  it("sends one email per kind of error per hour, and at most 20 a day", () => {
    const t = Date.parse("2026-12-03T09:00:00Z");
    expect(shouldAlert("a", t)).toBe(true);
    expect(shouldAlert("a", t + 59 * 60_000)).toBe(false);
    expect(shouldAlert("a", t + 61 * 60_000)).toBe(true);
    for (let i = 0; i < 18; i++) expect(shouldAlert(`k${i}`, t + 62 * 60_000)).toBe(true);
    expect(shouldAlert("one-too-many", t + 62 * 60_000)).toBe(false);
    expect(shouldAlert("next-day", Date.parse("2026-12-04T00:01:00Z"))).toBe(true);
  });

  it("drops the query string (client links carry tokens) and keeps the first line of the message", () => {
    const d = describeError(new Error("boom\nsecond line"), { source: "render", path: "/manage/abc?t=secret", method: "GET" });
    expect(d.body).toContain("render GET /manage/abc");
    expect(d.body).not.toContain("secret");
    expect(d.subject).toBe("[Booking app] Error: boom");
  });

  it("emails the admins once for a repeated error", async () => {
    const saved = process.env.ADMIN_EMAILS;
    process.env.ADMIN_EMAILS = "admin@firm.test, owner@firm.test";
    const sent: OutgoingMessage[] = [];
    const send = async (m: OutgoingMessage) => { sent.push(m); return {}; };
    await alertError(new Error("db down"), { source: "route", path: "/api/v1/bookings" }, send);
    await alertError(new Error("db down"), { source: "route", path: "/api/v1/bookings" }, send);
    process.env.ADMIN_EMAILS = saved;
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ channel: "email", to: "admin@firm.test, owner@firm.test" });
  });
});
