/**
 * Whether a booking is an online session. The firm's switch must be on; then the service decides ("Google Meet" or
 * in person), and staff can override that for one booking ("on" or "off").
 */
export function isOnlineSession(b: { meetingType: "in_person" | "google_meet"; meetingOverride: string | null }, firmEnabled: boolean): boolean {
  if (!firmEnabled) return false;
  if (b.meetingOverride === "on") return true;
  if (b.meetingOverride === "off") return false;
  return b.meetingType === "google_meet";
}

/**
 * Whether the client may have the meeting link: only once the session is paid (package and wallet credit count) or when
 * nothing is due. Partly paid is still pending.
 */
export function meetingLinkOpen(b: { paymentStatus: "pending" | "paid" | "failed" | "not_required" }): boolean {
  return b.paymentStatus === "paid" || b.paymentStatus === "not_required";
}

/** What clients see: a ready link, one on its way, or nothing (in-person). */
export type MeetingState = "none" | "ready" | "pending";
export function meetingState(b: { meetingUrl: string | null; online: boolean }): MeetingState {
  if (b.meetingUrl) return "ready";
  return b.online ? "pending" : "none";
}
