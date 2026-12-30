"use server";

import { redirect } from "next/navigation";
import { ACCESS_ROLES, type AccessRole } from "@/features/access/permissions";
import { revalidatePath } from "next/cache";
import { app } from "@/features/container";
import { DomainError, isDomainError } from "@/features/shared/errors";
import { DESIGNATIONS } from "@/features/staff/staff.dto";
import { clientReference } from "@/features/clients/clients.dto";
import { act, optional, optionalNumber, str } from "@/lib/form-actions";
import { parseQuestions } from "@/features/catalog/questions";
import { parseDayRanges } from "@/lib/hours-form";
import { zonedToUtc } from "@/lib/time";
import { isoDay } from "@/lib/format";
import { allowed, requirePermission, hasRole } from "@/lib/session";

/** The chosen role; anything unexpected becomes the least powerful one that treats clients. */
const accessRoleOf = (form: FormData): AccessRole => ACCESS_ROLES.find((r) => r === str(form, "accessRole")) ?? "psychologist";

/** The chosen designation, or null when none (or something that is not on the list) was sent. */
const designationOf = (form: FormData) => DESIGNATIONS.find((d) => d === str(form, "designation")) ?? null;

export async function createStaffAction(form: FormData) {
  const me = await requirePermission("staff.manage");
  const accessRole = accessRoleOf(form);
  await act("/admin/staff", "Staff member added", async () => {
    if (accessRole === "admin" && !hasRole(me, "admin")) throw new DomainError("forbidden", "Only admins can add admins");
    await app().staff.create({ staffId: me.id }, {
      name: str(form, "name"),
      email: str(form, "email"),
      accessRole,
      designation: designationOf(form),
      timezone: str(form, "timezone") || "Asia/Kolkata",
    });
  });
}

export async function updateStaffAction(staffId: string, form: FormData) {
  const me = await requirePermission("staff.manage");
  const path = `/admin/staff/${staffId}`;
  await act(path, "Saved", async () => {
    const target = await app().staff.get(staffId);
    if (target.accessRole === "admin" && !hasRole(me, "admin")) throw new DomainError("forbidden", "Only admins can change an admin's details");
    const accessRole = accessRoleOf(form);
    const changesAdmin = accessRole !== target.accessRole && (accessRole === "admin" || target.accessRole === "admin");
    if (changesAdmin && !hasRole(me, "admin")) throw new DomainError("forbidden", "Only admins can change admin roles");
    if (staffId === me.id && (accessRole !== me.accessRole || form.get("active") !== "on")) {
      throw new DomainError("invalid", "You can't change your own role or move yourself to past staff");
    }
    await app().staff.update({ staffId: me.id }, staffId, {
      name: str(form, "name"),
      email: str(form, "email"),
      accessRole,
      designation: designationOf(form),
      timezone: str(form, "timezone"),
      phoneE164: str(form, "phone"),
      active: form.get("active") === "on",
      // Only admins see the switch, so a manager saving the form leaves it as it is.
      clinicalAdmin: hasRole(me, "admin") ? form.get("clinicalAdmin") === "on" : undefined,
    });
    const offered = form.getAll("serviceIds").map(String);
    await app().staff.setServices({ staffId: me.id }, staffId, offered);
    // Typed in rupees; blank means "use the service's price".
    const prices = Object.fromEntries(
      offered.map((id) => {
        const raw = str(form, `price_${id}`).replace(/,/g, "");
        return [id, raw === "" ? null : Math.round(Number(raw) * 100)] as const;
      }),
    );
    if (Object.values(prices).some((p) => p !== null && Number.isNaN(p))) throw new DomainError("invalid", "Enter prices as plain numbers, e.g. 2500");
    await app().staff.setServicePrices({ staffId: me.id }, staffId, prices);
  });
}

export async function setHoursAction(staffId: string, form: FormData) {
  const me = await requirePermission("availability.manage");
  await act(`/admin/staff/${staffId}`, "Working hours saved", async () => {
    const ranges = [0, 1, 2, 3, 4, 5, 6].flatMap((d) => parseDayRanges(d, str(form, `day${d}`)));
    await app().schedules.setWeeklyHours({ staffId: me.id }, staffId, ranges);
  });
}

export async function addTimeOffAction(staffId: string, form: FormData) {
  const me = await requirePermission("availability.manage");
  await act(`/admin/staff/${staffId}`, "Time off added", async () => {
    const target = await app().staff.get(staffId);
    // The form sends local wall-clock times; interpret them in the staff member's time zone.
    await app().schedules.addTimeOff({ staffId: me.id }, staffId, {
      startsAt: zonedToUtc(str(form, "startsAt"), target.timezone),
      endsAt: zonedToUtc(str(form, "endsAt"), target.timezone),
      reason: optional(form, "reason"),
    });
  });
}

export async function removeTimeOffAction(staffId: string, timeOffId: string) {
  const me = await requirePermission("availability.manage");
  await act(`/admin/staff/${staffId}`, "Time off removed", () =>
    app().schedules.removeTimeOff({ staffId: me.id }, staffId, timeOffId),
  );
}

function serviceFields(form: FormData) {
  return {
    name: str(form, "name"),
    description: optional(form, "description"),
    durationMin: Number(str(form, "durationMin")),
    bufferBeforeMin: Number(str(form, "bufferBeforeMin") || 0),
    bufferAfterMin: Number(str(form, "bufferAfterMin") || 0),
    priceDisplay: optional(form, "priceDisplay"),
    slotIntervalMin: optionalNumber(form, "slotIntervalMin"),
    minNoticeMin: optionalNumber(form, "minNoticeMin"),
    maxNoticeDays: optionalNumber(form, "maxNoticeDays"),
    maxPerDay: optionalNumber(form, "maxPerDay"),
    location: optional(form, "location"),
    meetingType: str(form, "meetingType") === "google_meet" ? ("google_meet" as const) : ("in_person" as const),
    questions: parseQuestions(str(form, "questions")),
  };
}

export async function createServiceAction(form: FormData) {
  const me = await requirePermission("services.manage");
  await act("/admin/services", "Service added", () => app().catalog.create({ staffId: me.id }, serviceFields(form)));
}

export async function updateServiceAction(serviceId: string, form: FormData) {
  const me = await requirePermission("services.manage");
  await act(`/admin/services/${serviceId}`, "Saved", () =>
    app().catalog.update({ staffId: me.id }, serviceId, { ...serviceFields(form), active: form.get("active") === "on" }),
  );
}

export async function deleteServiceAction(serviceId: string) {
  const me = await requirePermission("services.manage");
  await act(`/admin/services/${serviceId}`, "Service deleted", async () => {
    await app().catalog.remove({ staffId: me.id }, serviceId);
    return "/admin/services";
  });
}

export async function setDateOverrideAction(staffId: string, form: FormData) {
  const me = await requirePermission("availability.manage");
  await act(`/admin/staff/${staffId}`, "Date-specific hours saved", async () => {
    const off = form.get("off") === "on";
    const ranges = off
      ? []
      : [1, 2]
          .map((n) => ({ startTime: str(form, `start${n}`), endTime: str(form, `end${n}`) }))
          .filter((r) => r.startTime || r.endTime);
    if (!off && !ranges.length) throw new DomainError("invalid", "Add hours for that date, or switch on \"Unavailable all day\"");
    await app().schedules.setDateOverride({ staffId: me.id }, staffId, { date: str(form, "date"), ranges });
  });
}

export async function removeDateOverrideAction(staffId: string, date: string) {
  const me = await requirePermission("availability.manage");
  await act(`/admin/staff/${staffId}`, "Date-specific hours removed", () =>
    app().schedules.removeDateOverride({ staffId: me.id }, staffId, date),
  );
}

export async function sendTestEmailAction(form: FormData) {
  await requirePermission("settings.manage");
  const to = str(form, "to");
  await act("/admin/settings", `Test email sent to ${to}. Check that inbox (and spam).`, () => app().mail.sendTest(to));
}

export async function sendSampleEmailAction(form: FormData) {
  await requirePermission("settings.manage");
  const to = str(form, "to");
  await act("/admin/settings", `Sample email sent to ${to}. Open it to check the design.`, () => app().mail.sendSample(to));
}

export async function updateSettingsAction(form: FormData) {
  const me = await requirePermission("settings.manage");
  await act("/admin/settings", "Settings saved", () =>
    app().settings.update({ staffId: me.id }, {
      name: str(form, "name"),
      timezone: str(form, "timezone"),
      currency: str(form, "currency"),
      bookingPrefix: str(form, "bookingPrefix"),
      slotIntervalMin: str(form, "slotIntervalMin"),
      minNoticeMin: str(form, "minNoticeMin"),
      maxNoticeDays: str(form, "maxNoticeDays"),
      clientCutoffMin: Number(str(form, "clientCutoffHours")) * 60,
      staffMaxPerDay: str(form, "staffMaxPerDay"),
      logoUrl: str(form, "logoUrl"),
      brandColor: str(form, "brandColor") || "#000000",
      welcomeText: str(form, "welcomeText"),
      resumeUrl: str(form, "resumeUrl"),
      onlinePayment: form.get("onlinePayment") === "on",
      meetEnabled: form.get("meetEnabled") === "on",
      emailBranded: form.get("emailBranded") === "on",
    }),
  );
}

export async function setMeetCalendarAction(form: FormData) {
  await requirePermission("settings.manage");
  const staffId = str(form, "meetStaffId") || null;
  await act("/admin/settings", staffId ? "Saved: that calendar now makes Meet links for therapists without their own" : "Saved: only therapists' own calendars make Meet links", () =>
    app().calendar.setMeetCalendar(staffId),
  );
}

const PROFILE_FIELDS = [
  "dateOfBirth", "age", "gender", "maritalStatus", "occupation", "education", "location", "address", "languages",
  "emergencyName", "emergencyRelation", "emergencyPhone", "referralSource", "consentSignedAt",
] as const;

/**
 * The form's registration date as the start of that day in the firm's time zone, or "" when it is the day the client
 * already counts as registered (or today, for a new client), so an unchanged form keeps the exact time.
 */
async function registeredAt(form: FormData, current: Date): Promise<string> {
  const day = str(form, "registeredOn");
  const tz = (await app().settings.get()).timezone;
  return !day || day === isoDay(current, tz) ? "" : zonedToUtc(`${day}T00:00`, tz).toISOString();
}

export async function updateClientProfileAction(clientId: string, form: FormData) {
  const me = await requirePermission("clients.view");
  const profile = Object.fromEntries(PROFILE_FIELDS.map((k) => [k, str(form, k)]));
  // Saved: back to the client. Failed: stay on the form so nothing typed is lost from view.
  await act(`/admin/clients/${clientId}/edit`, "Client saved", async () => {
    const current = await app().clients.get(clientId);
    await app().clients.updateProfile({ staffId: me.id }, clientId, {
      registeredAt: await registeredAt(form, current.createdAt),
      name: str(form, "name"),
      email: optional(form, "email"),
      whatsappOptIn: form.get("whatsappOptIn") === "on",
      notes: optional(form, "notes"),
      ...profile,
    });
    return `/admin/clients/${clientId}`;
  });
}

/** Coordinators, managers and admins: anyone who may open every client and see contact details. */
export async function changeClientPhoneAction(clientId: string, form: FormData) {
  const me = await requirePermission("clients.view");
  await act(`/admin/clients/${clientId}/edit`, "Mobile number changed", async () => {
    if (!allowed(me, "clients.contact")) throw new DomainError("forbidden", "Your role can't see or change contact details");
    await app().clients.changePhone({ staffId: me.id }, clientId, { phone: str(form, "phone") });
    return `/admin/clients/${clientId}`;
  });
}

export async function createClientAction(form: FormData) {
  const me = await requirePermission("clients.view");
  await act("/admin/clients/new", "Client added", async () => {
    const created = await app().clients.create({ staffId: me.id }, {
      name: str(form, "name"),
      phone: str(form, "phone"),
      email: optional(form, "email"),
      whatsappOptIn: form.get("whatsappOptIn") === "on",
      notes: optional(form, "notes"),
      ...Object.fromEntries(PROFILE_FIELDS.map((k) => [k, str(form, k)])),
      registeredAt: await registeredAt(form, new Date()),
    });
    if (str(form, "staffId")) await app().clients.assignTherapist({ staffId: me.id }, created.id, { staffId: str(form, "staffId") });
    return `/admin/clients/${created.id}`;
  });
}

/** Admins delete a staff member with no history (a test account); anyone with history moves to Past staff instead. */
export async function deleteStaffAction(staffId: string, form: FormData) {
  const me = await requirePermission("staff.manage");
  await act(`/admin/staff/${staffId}`, "Staff member deleted", async () => {
    if (!hasRole(me, "admin")) throw new DomainError("forbidden", "Only admins can delete staff");
    const target = await app().staff.get(staffId);
    // Typing the email stops a slip of the mouse deleting someone.
    if (str(form, "confirm").toLowerCase() !== target.email.toLowerCase()) throw new DomainError("invalid", `Type ${target.email} to confirm`);
    await app().staff.remove({ staffId: me.id }, staffId);
    return "/admin/staff";
  });
}

export async function deleteClientAction(clientId: string, form: FormData) {
  const me = await requirePermission("clients.delete");
  await act(`/admin/clients/${clientId}/edit`, "Moved to the Bin. You can restore them for 30 days.", async () => {
    const c = await app().clients.get(clientId);
    // Typing the client ID stops a slip of the mouse deleting someone.
    if (str(form, "confirm").toUpperCase() !== clientReference(c.number)) throw new DomainError("invalid", `Type ${clientReference(c.number)} to confirm`);
    await app().clients.remove({ staffId: me.id }, clientId);
    return "/admin/clients";
  });
}

export async function endTherapyAction(clientId: string, form: FormData) {
  const me = await requirePermission("clients.view");
  await act(`/admin/clients/${clientId}`, "Therapy ended", () =>
    app().clients.endTherapy({ staffId: me.id }, clientId, { reason: str(form, "exitReason"), note: optional(form, "exitNote") }),
  );
}

export async function mergeClientAction(clientId: string, form: FormData) {
  const me = await requirePermission("clients.delete");
  await act(`/admin/clients/${clientId}/edit`, "Merged", async () => {
    const kept = await app().clients.merge({ staffId: me.id }, clientId, str(form, "into"));
    return `/admin/clients/${kept.id}?ok=${encodeURIComponent(`Merged: everything is on ${clientReference(kept.number)} now`)}`;
  });
}

export async function restoreClientAction(clientId: string) {
  const me = await requirePermission("clients.delete");
  await act("/admin/clients/bin", "Client restored", async () => {
    await app().clients.restore({ staffId: me.id }, clientId);
    return `/admin/clients/${clientId}`;
  });
}

export async function purgeClientAction(clientId: string) {
  const me = await requirePermission("clients.delete");
  await act("/admin/clients/bin", "Client's details wiped; their records are kept", () => app().clients.purge({ staffId: me.id }, clientId));
}

export async function assignTherapistAction(clientId: string, form: FormData) {
  // Anyone with the clients list (the coordinators) may choose the first psychologist; changing one needs "clients.reassign"
  // (admins and managers).
  const me = await requirePermission("clients.view");
  await act(`/admin/clients/${clientId}`, "Psychologist assigned", async () => {
    if (!allowed(me, "clients.reassign") && (await app().clients.therapistHistory(clientId)).some((p) => !p.endsAt)) {
      throw new DomainError("forbidden", "Only admins and managers can change a client's psychologist");
    }
    await app().clients.assignTherapist({ staffId: me.id }, clientId, { staffId: str(form, "staffId"), reason: str(form, "reason") });
  });
}

export type NewApiKeyState ={ key?: string; name?: string; error?: string } | null;

/** Returns the raw key to the form instead of redirecting, so it never lands in a URL or the server logs. */
export async function createApiKeyAction(_prev: NewApiKeyState, form: FormData): Promise<NewApiKeyState> {
  await requirePermission("settings.manage");
  try {
    // Only these two can be issued from the screen; "staff" keys stay a command-line job.
    const scope = str(form, "scope") === "otp" ? "otp" : "website";
    const { key, record } = await app().apiKeys.create({ name: str(form, "name"), scopes: [scope] });
    revalidatePath("/admin/settings/api");
    revalidatePath("/admin/otp");
    return { key, name: record.name };
  } catch (err) {
    if (isDomainError(err)) return { error: err.message };
    throw err;
  }
}

export async function revokeApiKeyAction(id: string) {
  await requirePermission("settings.manage");
  await app().apiKeys.revoke(id);
  redirect("/admin/settings/api?ok=" + encodeURIComponent("API key revoked. Sites using it stop working now"));
}

export async function addHolidayAction(form: FormData) {
  const me = await requirePermission("settings.manage");
  await act("/admin/settings/holidays", "Holiday added", () => app().holidays.add({ staffId: me.id }, { date: str(form, "date"), name: str(form, "name") }));
}

export async function removeHolidayAction(id: string) {
  const me = await requirePermission("settings.manage");
  await act("/admin/settings/holidays", "Holiday removed", () => app().holidays.remove({ staffId: me.id }, id));
}

export async function disconnectCalendarAction(staffId: string) {
  await requirePermission("staff.manage");
  await act(`/admin/staff/${staffId}`, "Google Calendar disconnected", () => app().calendar.disconnect(staffId));
}

export async function calendarOptionsAction(staffId: string, form: FormData) {
  await requirePermission("staff.manage");
  await act(`/admin/staff/${staffId}`, "Calendar settings saved", () =>
    app().calendar.setOptions(staffId, { pushBookings: form.get("pushBookings") === "on", blockBusy: form.get("blockBusy") === "on", inviteClients: form.get("inviteClients") === "on", createMeetLinks: form.get("createMeetLinks") === "on" }),
  );
}

export async function syncCalendarAction(staffId: string) {
  await requirePermission("staff.manage");
  await act(`/admin/staff/${staffId}`, "Calendar synced", () => app().calendar.syncNow(staffId));
}
