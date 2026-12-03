import { createSenders } from "@/features/workflows/senders";
import type { Sender } from "@/features/workflows/workflows.dto";
import { adminEmails } from "@/lib/env";

/**
 * Emails the admins (ADMIN_EMAILS) when the live app hits an unexpected error, so problems are noticed without
 * reading server logs. At most one email per kind of error per hour and 20 a day. Query strings are dropped from
 * paths because client links carry secret tokens there.
 */
const HOUR = 60 * 60_000;
const DAILY_MAX = 20;
const lastSent = new Map<string, number>();
let day = "";
let sentToday = 0;

export function shouldAlert(key: string, now = Date.now()): boolean {
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) { day = today; sentToday = 0; }
  const last = lastSent.get(key);
  if (last !== undefined && now - last < HOUR) return false;
  if (sentToday >= DAILY_MAX) return false;
  if (lastSent.size > 500) lastSent.clear();
  lastSent.set(key, now);
  sentToday += 1;
  return true;
}

/** Forget what was sent (tests). */
export function resetAlerts() {
  lastSent.clear();
  day = "";
  sentToday = 0;
}

export function describeError(err: unknown, where: { source: string; path?: string; method?: string }) {
  const e = err instanceof Error ? err : new Error(String(err));
  const message = (e.message || e.name || "Unknown error").split("\n")[0].slice(0, 300);
  const path = where.path?.split("?")[0];
  const digest = (err as { digest?: string })?.digest;
  const stack = (e.stack ?? "").split("\n").slice(1, 6).map((l) => l.trim()).join("\n");
  return {
    key: `${where.source}|${path ?? ""}|${message}`,
    subject: `[Booking app] Error: ${message.slice(0, 80)}`,
    body: [
      `The booking app (book.mindlap.in) hit an error.`,
      ``,
      `Where: ${where.source}${where.method ? ` ${where.method}` : ""}${path ? ` ${path}` : ""}`,
      `Error: ${message}`,
      digest ? `Digest: ${digest}` : "",
      `Time: ${new Date().toISOString()}`,
      ``,
      stack,
      ``,
      `The same error is emailed at most once an hour. Full details are in the server logs (docker compose -p mindlap logs app).`,
    ].filter((l) => l !== "").join("\n"),
  };
}

export async function alertError(err: unknown, where: { source: string; path?: string; method?: string }, send?: Sender) {
  try {
    if (process.env.NODE_ENV !== "production" && !send) return;
    const to = adminEmails();
    if (!to.length) return;
    const d = describeError(err, where);
    if (!shouldAlert(d.key)) return;
    const sender = send ?? createSenders().email;
    await sender({ channel: "email", to: to.join(", "), subject: d.subject, body: d.body });
  } catch (alertErr) {
    console.error("Could not email the error alert", alertErr);
  }
}
