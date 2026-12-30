import type { Actor } from "@/features/audit/audit.types";
import type { BookingDTO } from "@/features/bookings/bookings.dto";
import type { CatalogRepository } from "@/features/catalog/catalog.repository";
import type { SettingsRepository } from "@/features/settings/settings.repository";
import { DomainError } from "@/features/shared/errors";
import { isUuid } from "@/features/shared/validation";
import { bookingReference, type BookingEvent } from "@/features/bookings/bookings.dto";
import { longDayLabel, timeLabel } from "@/lib/format";
import { isOnlineSession, meetingLinkOpen } from "@/features/bookings/meeting";
import { addToCalendarLinks } from "@/lib/ics";
import { renderBrandedEmail } from "./email-design";
import { render, type TemplateVars } from "./templates";
import {
  NotConfigured,
  type BookingContextDTO,
  type EmailConfig,
  type OutgoingMessage,
  type Sender,
  type WebhookConfig,
  type WhatsappConfig,
  type WorkflowChannel,
  type WorkflowDTO,
  type WorkflowTrigger,
} from "./workflows.dto";
import type { WorkflowsRepository } from "./workflows.repository";
import { workflowInput, type WorkflowInput } from "./workflows.schemas";

const MIN = 60_000;
const MAX_ATTEMPTS = 3;
/** Wait before the 2nd and 3rd try. */
const RETRY_AFTER_MIN = [1, 10];
/** How long a claimed message stays ours before another worker may take it, if we die mid-send. */
const LEASE_MIN = 5;

/** Event-driven triggers fire from a booking event; the two time-based ones are planned from the booking's own times. */
const TIME_BASED: WorkflowTrigger[] = ["appointment_start", "appointment_end"];
const FIRES_WITH_BOOKING: BookingEvent["type"][] = ["booked", "rescheduled"];

export type Senders = Record<WorkflowChannel, Sender>;
type Firm = { name: string; timezone: string; bookingPrefix: string; resumeUrl: string | null; meetEnabled: boolean; emailBranded: boolean; logoUrl: string | null };

/**
 * Workflows: "when X happens to a booking, send Y". Booking events queue messages (a message is a row, so it
 * survives restarts and can be cancelled when the booking moves); a worker calls `processDue` to send them.
 * Nothing here can fail a booking: callers treat `onBookingEvent` as best effort.
 */
/** Events whose email carries a calendar entry: the appointment appears, moves or disappears with these. */
const INVITE_TRIGGERS: WorkflowTrigger[] = ["booked", "rescheduled", "cancelled", "payment_success"];

/** Psychologists hear about a session only once it is paid (or nothing is due), never about an unpaid attempt. */
export function paidSession(b: Pick<BookingDTO, "paymentStatus" | "slotReleased">): boolean {
  return !b.slotReleased && (b.paymentStatus === "paid" || b.paymentStatus === "not_required");
}

const toStaffMember = (w: WorkflowDTO) => (w.channel === "email" || w.channel === "whatsapp") && (w.config as { recipient?: string }).recipient === "staff";

const mentionsMeetingLink = (w: WorkflowDTO) => /\{\{\s*meeting_link\s*\}\}/.test(JSON.stringify(w.config));

export function createWorkflowsService(deps: {
  workflowsRepo: WorkflowsRepository;
  catalogRepo: CatalogRepository;
  settingsRepo: SettingsRepository;
  senders: Senders;
  /** Signed link where the client can move or cancel the booking; null when the app has no secret to sign with. */
  manageLink: (bookingId: string) => string | null;
  /** The bare token inside that link, for building a link to the firm's own website page. */
  manageToken: (bookingId: string) => string | null;
  /** Address of the booking's downloadable calendar file (without the token), for the {{add_to_calendar}} link. */
  calendarFileUrl?: (bookingId: string) => string;
  /** The app's own link that opens the online session (it redirects to Meet), signed for this booking. */
  joinLink?: (bookingId: string) => string | null;
  /** The app's own logo address, used in emails when the firm has not set a logo of its own. */
  defaultLogoUrl?: string | null;
}) {
  const { workflowsRepo, catalogRepo, settingsRepo, senders, manageLink, manageToken, calendarFileUrl, joinLink, defaultLogoUrl } = deps;

  async function get(id: string): Promise<WorkflowDTO> {
    const row = isUuid(id) ? await workflowsRepo.findById(id) : null;
    if (!row) throw new DomainError("not_found", `Workflow ${id} not found`);
    return row;
  }

  async function checkServices(serviceIds: string[]) {
    if (!serviceIds.length) return;
    const known = new Set((await catalogRepo.list()).map((s) => s.id));
    const missing = serviceIds.filter((id) => !known.has(id));
    if (missing.length) throw new DomainError("invalid", `Service ${missing.join(", ")} not found`);
  }

  function when(w: WorkflowDTO, ctx: BookingContextDTO, now: Date): Date | null {
    const offset = w.offsetMin * MIN;
    if (TIME_BASED.includes(w.trigger)) {
      const base = (w.trigger === "appointment_start" ? ctx.startsAt : ctx.endsAt).getTime();
      const at = w.timing === "before" ? base - offset : w.timing === "after" ? base + offset : base;
      // A reminder whose moment has passed (booked 1 hour ahead, reminder 24 hours before) is simply not sent.
      return at < now.getTime() ? null : new Date(at);
    }
    return new Date(now.getTime() + (w.timing === "after" ? offset : 0));
  }

  async function onBookingEvent(event: BookingEvent) {
    if (event.type === "meeting_changed") return; // nothing to tell the client; the calendar sync handles it
    const now = event.at;
    // Unsent messages for the old time (or a cancelled booking) must not go out.
    await workflowsRepo.cancelQueued([event.type === "rescheduled" ? event.previousBookingId : event.type === "cancelled" ? event.bookingId : undefined].filter((x): x is string => Boolean(x)));
    const ctx = await workflowsRepo.context(event.bookingId);
    if (!ctx) return;
    const fires: WorkflowTrigger[] = [event.type, ...(FIRES_WITH_BOOKING.includes(event.type) ? TIME_BASED : [])];
    // A desk booking is announced when it is made, before it is paid; the client's confirmation and the
    // psychologist's notice go out once the payment arrives, so its "booked" messages are queued then.
    const staffBookedNow = event.type === "payment_success" && ctx.source === "staff";
    const runs = (await workflowsRepo.list())
      .filter((w) => w.active && (fires.includes(w.trigger) || (staffBookedNow && w.trigger === "booked"))
        && (!w.serviceIds.length || w.serviceIds.includes(ctx.serviceId))
        // Not queued for an unpaid booking at all: each message is queued once per booking, so it waits for the payment.
        // The psychologist's notice always waits; the client's confirmation waits only on a desk booking, which CCD
        // collects payment for (a website booking with online payment off is confirmed as it is made).
        && !(w.trigger === "booked" && !paidSession(ctx) && (toStaffMember(w) || (ctx.source === "staff" && w.channel !== "webhook"))))
      .flatMap((w) => {
        const at = when(w, ctx, now);
        return at ? [{ workflowId: w.id, bookingId: ctx.bookingId, scheduledFor: at }] : [];
      });
    await workflowsRepo.enqueue(runs);
  }

  /** The firm's own page where the client finishes paying: their address plus the booking and a secure token. */
  function resumeLink(bookingId: string, base: string | null): string {
    const token = manageToken(bookingId);
    if (!base || !token) return "";
    const url = new URL(base);
    url.searchParams.set("booking", bookingId);
    url.searchParams.set("token", token);
    return url.toString();
  }

  /** Where the calendar entry gets its title and notes; shared by the invite and the add-to-calendar links. */
  function eventText(ctx: BookingContextDTO, firm: Firm) {
    const join = meetingLink(ctx, firm);
    return {
      title: `${ctx.serviceName} with ${ctx.staffName}`,
      description: `Booking ${bookingReference(firm.bookingPrefix, ctx.number)} at ${firm.name}${join ? `\nJoin online: ${join}` : ""}`,
    };
  }

  /** The join link for a paid online session (empty until it is paid), valid from the moment of booking even if Google is still making the Meet link. */
  function meetingLink(ctx: BookingContextDTO, firm: Firm): string {
    const online = isOnlineSession(ctx, firm.meetEnabled) || Boolean(ctx.meetingUrl);
    return online && meetingLinkOpen(ctx) ? joinLink?.(ctx.bookingId) ?? "" : "";
  }

  function vars(ctx: BookingContextDTO, firm: Firm): TemplateVars {
    const links = addToCalendarLinks({ start: ctx.startsAt, end: ctx.endsAt, location: ctx.location, ...eventText(ctx, firm) });
    const token = manageToken(ctx.bookingId);
    return {
      meeting_link: meetingLink(ctx, firm),
      add_to_google: links.google,
      add_to_outlook: links.outlook,
      add_to_calendar: token && calendarFileUrl ? `${calendarFileUrl(ctx.bookingId)}?t=${token}` : "",
      client_name: ctx.clientName,
      client_phone: ctx.clientPhone,
      service: ctx.serviceName,
      staff: ctx.staffName,
      date: longDayLabel(ctx.startsAt, firm.timezone),
      time: timeLabel(ctx.startsAt, firm.timezone),
      booking_id: bookingReference(firm.bookingPrefix, ctx.number),
      location: ctx.location ?? "",
      amount: ctx.amountPaise ? `₹${(ctx.amountPaise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : "",
      resume_link: resumeLink(ctx.bookingId, firm.resumeUrl),
      manage_link: manageLink(ctx.bookingId) ?? "",
      firm_name: firm.name,
      cancel_reason: ctx.cancellationReason ?? "",
    };
  }

  /** The message to send and a readable copy for the log, or a reason there's nobody to send it to. */
  function compose(
    w: WorkflowDTO,
    ctx: BookingContextDTO,
    firm: Firm,
  ): { msg: OutgoingMessage; to: string; summary: string } | { skip: string } {
    const v = vars(ctx, firm);
    // A reminder built around the join link waits for the payment; the confirmation sent on payment carries the link.
    // WhatsApp also refuses a template with an empty value. Other emails still go, without the link.
    if (w.channel !== "webhook" && !toStaffMember(w) && !meetingLinkOpen(ctx) && mentionsMeetingLink(w) && (w.channel === "whatsapp" || TIME_BASED.includes(w.trigger))) {
      return { skip: "Not paid yet, so the meeting link is not sent" };
    }
    if (w.channel === "email") {
      const c = w.config as EmailConfig;
      // Psychologists hear only about sessions that are on, never about unpaid or failed online attempts.
      if (c.recipient === "staff" && !paidSession(ctx)) return { skip: "Not paid yet" };
      const to = c.recipient === "staff" ? ctx.staffEmail : ctx.clientEmail;
      if (!to) return { skip: "The client has no email address" };
      const subject = render(c.subject, v);
      const body = render(c.body, v);
      // Invites only go to the client, and only where the calendar entry itself changes.
      const invite =
        c.attachInvite && c.recipient !== "staff" && INVITE_TRIGGERS.includes(w.trigger)
          ? {
              method: ctx.status === "cancelled" ? ("CANCEL" as const) : ("REQUEST" as const),
              uid: ctx.calendarUid,
              // A cancellation must outrank every earlier version of the entry.
              sequence: ctx.calendarSequence + (ctx.status === "cancelled" ? 1 : 0),
              start: ctx.startsAt,
              end: ctx.endsAt,
              ...eventText(ctx, firm),
              location: ctx.location,
              url: meetingLink(ctx, firm) || null,
              attendee: { name: ctx.clientName, email: to },
            }
          : undefined;
      // The styled version is made from the template itself, not from the filled-in text, so a client's name can't be read as markup.
      const styled = firm.emailBranded
        ? renderBrandedEmail({ template: c.body, vars: v, subject, firmName: firm.name, logoUrl: firm.logoUrl ?? defaultLogoUrl ?? null })
        : null;
      const plain = styled ? styled.text : body;
      return {
        msg: { channel: "email", to, subject, body: plain, html: styled?.html, invite },
        to,
        summary: `${subject}\n\n${plain}${invite ? `\n\n[Calendar invite attached: ${invite.method}]` : ""}`,
      };
    }
    if (w.channel === "whatsapp") {
      const c = w.config as WhatsappConfig;
      const toStaff = c.recipient === "staff";
      if (toStaff && !paidSession(ctx)) return { skip: "Not paid yet" };
      if (toStaff && !ctx.staffPhone) return { skip: "The staff member has no WhatsApp number" };
      if (!toStaff && !ctx.whatsappOptIn) return { skip: "The client has not agreed to WhatsApp messages" };
      const to = toStaff ? ctx.staffPhone! : ctx.clientPhone;
      const params = c.params.map((p) => render(p, v));
      return {
        msg: { channel: "whatsapp", to, templateName: c.templateName, language: c.language, params },
        to,
        summary: `Template ${c.templateName} (${c.language}): ${params.join(" | ")}`,
      };
    }
    const c = w.config as WebhookConfig;
    const payload = {
      event: w.trigger,
      workflow: w.name,
      firm: firm.name,
      booking: {
        id: ctx.bookingId,
        reference: v.booking_id,
        status: ctx.status,
        service: ctx.serviceName,
        staff: ctx.staffName,
        start: ctx.startsAt.toISOString(),
        end: ctx.endsAt.toISOString(),
        cancellationReason: ctx.cancellationReason,
        location: ctx.location,
        manageLink: manageLink(ctx.bookingId),
      },
      client: { name: ctx.clientName, phone: ctx.clientPhone, email: ctx.clientEmail },
    };
    return { msg: { channel: "webhook", url: c.url, payload }, to: c.url, summary: JSON.stringify(payload, null, 2) };
  }

  async function sendOne(run: { id: string; workflowId: string; bookingId: string; attempts: number }, now: Date) {
    const w = await workflowsRepo.findById(run.workflowId);
    const ctx = await workflowsRepo.context(run.bookingId);
    if (!w || !w.active || !ctx) return workflowsRepo.finish(run.id, { status: "skipped", error: "The workflow or booking no longer exists" });
    if (ctx.status === "cancelled" && w.trigger !== "cancelled") {
      return workflowsRepo.finish(run.id, { status: "skipped", error: "The booking was cancelled" });
    }
    const out = compose(w, ctx, await settingsRepo.get());
    if ("skip" in out) return workflowsRepo.finish(run.id, { status: "skipped", error: out.skip });
    try {
      const res = await senders[w.channel](out.msg);
      await workflowsRepo.finish(run.id, { status: "sent", recipient: out.to, message: out.summary, providerMessageId: res.providerMessageId });
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      const base = { recipient: out.to, message: out.summary, error };
      if (err instanceof NotConfigured) return workflowsRepo.finish(run.id, { ...base, status: "skipped" });
      if (run.attempts >= MAX_ATTEMPTS) return workflowsRepo.finish(run.id, { ...base, status: "failed" });
      await workflowsRepo.retryAt(run.id, new Date(now.getTime() + RETRY_AFTER_MIN[run.attempts - 1] * MIN), error);
    }
  }

  return {
    get,
    list: () => workflowsRepo.list(),
    runs: async (id: string, limit = 50) => workflowsRepo.listRuns((await get(id)).id, limit),
    onBookingEvent,

    async create(actor: Actor, input: WorkflowInput) {
      const data = workflowInput.parse(input);
      await checkServices(data.serviceIds);
      return workflowsRepo.create(data, { actor, action: "create", entity: "workflow", details: { name: data.name, trigger: data.trigger } });
    },

    async update(actor: Actor, id: string, input: WorkflowInput) {
      const data = workflowInput.parse(input);
      await get(id);
      await checkServices(data.serviceIds);
      const row = await workflowsRepo.update(id, data, { actor, action: "update", entity: "workflow", entityId: id, details: { name: data.name } });
      if (!row) throw new DomainError("not_found", `Workflow ${id} not found`);
      return row;
    },

    async remove(actor: Actor, id: string) {
      const w = await get(id);
      await workflowsRepo.remove(id, { actor, action: "delete", entity: "workflow", entityId: id, details: { name: w.name } });
    },

    /** Sends what is due. Safe to call from several places at once. */
    async processDue(opts: { now?: Date; limit?: number } = {}) {
      const now = opts.now ?? new Date();
      const due = await workflowsRepo.claimDue(now, opts.limit ?? 25, LEASE_MIN);
      for (const run of due) {
        try {
          await sendOne(run, now);
        } catch (err) {
          // A bug or a dropped database connection: leave the lease to expire and try again later.
          console.error(`Workflow run ${run.id} failed`, err);
        }
      }
      return due.length;
    },
  };
}

export type WorkflowsService = ReturnType<typeof createWorkflowsService>;
