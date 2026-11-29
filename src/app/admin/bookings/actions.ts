"use server";

import { DomainError } from "@/features/shared/errors";
import { app } from "@/features/container";
import type { PaymentStatus } from "@/features/bookings/bookings.dto";
import type { BookingActor } from "@/features/bookings/bookings.service";
import { act, answersFromForm, optional, str } from "@/lib/form-actions";
import { redirect } from "next/navigation";
import { allowed, isFrontDesk, requirePermission, requireStaff } from "@/lib/session";

const deskActor = (staffId: string): BookingActor => ({ staffId, mode: "staff" });

/** Managers, admins and coordinators may change any booking; other staff only bookings in their own diary. */
async function requireBookingAccess(id: string) {
  const me = await requireStaff();
  if (isFrontDesk(me)) return me;
  const b = await app().bookings.get(id);
  if (b.staffId !== me.id) throw new Error("You can only change bookings in your own diary.");
  return me;
}

/**
 * Moving, cancelling and anything to do with money is booking work: only roles with "Book sessions for clients" (the CCD and
 * admins by default) may do it, on top of being able to see the booking. Seeing a diary is not enough.
 */
async function requireBookingChange(id: string, permission: "bookings.create" | "bookings.reschedule" = "bookings.create") {
  const me = await requireBookingAccess(id);
  if (!allowed(me, permission)) {
    const error = permission === "bookings.reschedule"
      ? "Only admins, managers and the coordinators (CCD) can reschedule bookings."
      : "Only the coordinators (CCD) can move, cancel or take payment for bookings. Ask them to do it.";
    redirect(`/admin/bookings/${id}?${new URLSearchParams({ error })}`);
  }
  return me;
}

export async function createBookingAction(form: FormData) {
  const me = await requirePermission("bookings.create");
  const back = `/admin/bookings/new?${new URLSearchParams({
    service: str(form, "serviceId"),
    staff: str(form, "staffId"),
    date: str(form, "date"),
    start: str(form, "start"),
  })}`;
  await act(back, "Booked", async () => {
    const { booking } = await app().bookings.create(deskActor(me.id), {
      serviceId: str(form, "serviceId"),
      staffId: optional(form, "staffId"),
      start: str(form, "start"),
      client: {
        name: str(form, "clientName"),
        phone: str(form, "clientPhone"),
        email: optional(form, "clientEmail"),
        whatsappOptIn: form.get("whatsappOptIn") === "on",
      },
      followUp: form.get("followUp") === "on",
      notes: optional(form, "notes"),
      formAnswers: answersFromForm(form),
    });
    // How the client pays: a QR later (default), their package credit or wallet, or a package sold now.
    const pay = str(form, "pay");
    const done = (msg: string) => `/admin/bookings/${booking.id}?ok=${encodeURIComponent(msg)}`;
    const failed = (msg: string) => `/admin/bookings/${booking.id}?error=${encodeURIComponent(`Booked, but ${msg}`)}`;
    if (pay === "credit" || pay === "package") {
      try {
        if (pay === "package" && str(form, "packageBy") !== "paid") {
          // Paid by QR: the booking's amount becomes the package price; the package is sold when the payment arrives.
          if (!(allowed(me, "packages.sell") || allowed(me, "packages.manage"))) return failed("you can't sell packages");
          const pkg = (await app().packages.list()).find((p) => p.id === str(form, "packageId"));
          if (!pkg) return failed("that package was not found");
          await app().bookings.preparePackageSale(deskActor(me.id), booking.id, pkg);
          return done("Booked. Share the QR below: it charges the package price");
        }
        if (pay === "package") {
          if (!(allowed(me, "packages.sell") || allowed(me, "packages.manage"))) return failed("you can't sell packages");
          await app().packages.sell({ staffId: me.id }, booking.clientId, { packageId: str(form, "packageId"), paymentNote: optional(form, "paymentNote") });
        }
        await app().bookings.useCredit({ staffId: me.id }, booking.id);
        return done(pay === "package" ? "Booked and paid with the new package" : "Booked and paid with the client's credit");
      } catch (err) {
        return failed(err instanceof Error ? err.message.charAt(0).toLowerCase() + err.message.slice(1) : "the payment step failed");
      }
    }
    return `/admin/bookings/${booking.id}`;
  });
}

export async function rescheduleBookingAction(id: string, start: string, staffId: string) {
  const me = await requireBookingChange(id, "bookings.reschedule");
  await act(`/admin/bookings/${id}`, "Booking moved", async () => {
    const moved = await app().bookings.reschedule(deskActor(me.id), id, { start, staffId });
    return `/admin/bookings/${moved.id}`;
  });
}

/** Same day and time, another psychologist: the booking moves (payment and history go with it). */
export async function changePsychologistAction(id: string, form: FormData) {
  const me = await requireBookingChange(id, "bookings.reschedule");
  await act(`/admin/bookings/${id}`, "Psychologist changed", async () => {
    const b = await app().bookings.get(id);
    const staffId = str(form, "staffId");
    if (!staffId || staffId === b.staffId) throw new DomainError("invalid", "Choose another psychologist");
    const moved = await app().bookings.reschedule(deskActor(me.id), id, { start: b.startsAt.toISOString(), staffId });
    return `/admin/bookings/${moved.id}?ok=${encodeURIComponent(`Now with ${moved.staffName}, same time`)}`;
  });
}

export async function cancelBookingAction(id: string, form: FormData) {
  const me = await requireBookingChange(id);
  await act(`/admin/bookings/${id}`, "Booking cancelled", () =>
    app().bookings.cancel(deskActor(me.id), id, { reason: optional(form, "reason") }),
  );
}

export async function markBookingAction(id: string, status: "completed" | "no_show" | "upcoming", form: FormData) {
  const me = await requireBookingAccess(id);
  const by = str(form, "by");
  await act(`/admin/bookings/${id}`, "Status updated", () =>
    app().bookings.markStatus(deskActor(me.id), id, status, { noShowBy: by === "client" || by === "staff" ? by : undefined }),
  );
}

/** From Pending case notes: the session never took place, so there is no note to write. Marks it missed (no-show). */
export async function sessionNotHeldAction(id: string, form: FormData) {
  const me = await requireBookingAccess(id);
  const by = str(form, "by");
  await act("/admin/case-histories/pending", "Marked as not held. It no longer needs a note.", async () => {
    if (by === "psychologist_left" || by === "not_paid") await app().bookings.waiveNote(deskActor(me.id), id, by);
    else if (by === "client" || by === "staff") await app().bookings.markStatus(deskActor(me.id), id, "no_show", { noShowBy: by });
    else throw new DomainError("invalid", "Choose why there is no note");
    return `/admin/case-histories/pending?ok=${encodeURIComponent("Marked as not held. It no longer needs a note.")}`;
  });
}

export async function setPaymentAction(id: string, status: PaymentStatus) {
  const me = await requireBookingChange(id);
  await act(`/admin/bookings/${id}`, "Payment updated", () => app().bookings.setPayment({ staffId: me.id }, id, status));
}

export async function useCreditAction(id: string) {
  const me = await requireBookingChange(id);
  await act(`/admin/bookings/${id}`, "Paid with the client's credit", () => app().bookings.useCredit({ staffId: me.id }, id));
}

export async function meetingAction(id: string, action: "add" | "remove" | "reset") {
  const me = await requireBookingAccess(id);
  const done = { add: "Meet link requested", remove: "Online link removed", reset: "Back to the service's setting" } as const;
  await act(`/admin/bookings/${id}`, done[action], () => app().bookings.setMeeting({ staffId: me.id }, id, { action }));
}

export async function manualMeetingAction(id: string, form: FormData) {
  const me = await requireBookingAccess(id);
  await act(`/admin/bookings/${id}`, "Link saved", () => app().bookings.setMeeting({ staffId: me.id }, id, { action: "manual", url: str(form, "url") }));
}

export async function updateBookingNotesAction(id: string, form: FormData) {
  const me = await requireBookingAccess(id);
  await act(`/admin/bookings/${id}`, "Notes saved", () => app().bookings.updateNotes({ staffId: me.id }, id, optional(form, "notes")));
}

/** Admins and managers remove a payment staff typed in after the client had already paid. */
export async function removeDuplicatePaymentAction(id: string, paymentId: string) {
  const me = await requirePermission("clients.delete");
  await act(`/admin/bookings/${id}`, "Double entry removed", () => app().payments.removeStaffDuplicate({ staffId: me.id }, paymentId));
}

/** Staff type in a payment (cash, a transfer, or one the website couldn't report). Amount is entered in rupees. */
export async function recordPaymentAction(id: string, form: FormData) {
  const me = await requireBookingChange(id);
  await act(`/admin/bookings/${id}`, "Payment recorded", () =>
    app().payments.recordManual({ staffId: me.id }, id, {
      amountPaise: Math.round(Number(str(form, "amount").replace(/,/g, "")) * 100),
      method: optional(form, "method"),
      razorpayPaymentId: optional(form, "razorpayPaymentId"),
      razorpayOrderId: optional(form, "razorpayOrderId"),
      notes: optional(form, "notes"),
      status: "paid",
    }),
  );
}
