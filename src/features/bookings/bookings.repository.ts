import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db, Tx } from "@/db";
import { booking, business, client, notification, payment, service, slotHold, staff, staffService } from "@/db/schema";
import { writeAudit } from "@/features/audit/audit.repository";
import type { AuditEntry } from "@/features/audit/audit.types";
import type { ClientContact } from "@/features/clients/clients.dto";
import { assignInitialTherapist, registeredClientWhere, upsertClient } from "@/features/clients/clients.repository";
import type { Allocation } from "@/features/packages/packages.dto";
import { applyCredits, moveCredits, restoreReturnedCredits, returnCredits } from "@/features/packages/packages.repository";
import { PG_EXCLUSION_VIOLATION, PG_UNIQUE_VIOLATION, pgError } from "@/features/shared/db-errors";
import type { BookingDTO, BookingSource, BookingStatus, NoShowBy, PaymentStatus } from "./bookings.dto";

const columns = {
  id: booking.id,
  number: booking.number,
  serviceId: booking.serviceId,
  serviceName: service.name,
  staffId: booking.staffId,
  staffName: staff.name,
  clientId: booking.clientId,
  clientName: client.name,
  clientPhone: client.phoneE164,
  clientEmail: client.email,
  startsAt: booking.startsAt,
  endsAt: booking.endsAt,
  status: booking.status,
  paymentStatus: booking.paymentStatus,
  paymentDueAt: booking.paymentDueAt,
  resumeUntil: booking.resumeUntil,
  slotReleased: booking.slotReleased,
  amountPaise: booking.amountPaise,
  pricePaise: booking.pricePaise,
  creditMilli: booking.creditMilli,
  creditPaise: booking.creditPaise,
  meetingType: service.meetingType,
  meetingUrl: booking.meetingUrl,
  meetingSource: sql<"google" | "manual" | null>`${booking.meetingSource}`,
  meetingOverride: sql<"on" | "off" | null>`${booking.meetingOverride}`,
  noShowBy: booking.noShowBy,
  source: booking.source,
  isFollowUp: booking.isFollowUp,
  followUpSource: booking.followUpSource,
  notes: booking.notes,
  formAnswers: booking.formAnswers,
  cancellationReason: booking.cancellationReason,
  cancelledBy: booking.cancelledBy,
  rescheduledFromId: booking.rescheduledFromId,
  movedToId: sql<string | null>`(select n.id from booking n where n.rescheduled_from_id = ${booking.id} limit 1)`,
  packageToSellName: sql<string | null>`(select p.name from package p where p.id = ${booking.packageToSellId})`,
  // Which of the client's real sessions this is (1st, 2nd...), counting this one; none for a cancelled or missed one.
  sessionNo: sql<number | null>`case when ${booking.status} in ('cancelled', 'no_show') then null else
    (select count(*)::int from booking x where x.client_id = ${booking.clientId}
      and x.status not in ('cancelled', 'no_show') and not x.slot_released
      and x.payment_status <> 'failed' and (x.payment_status <> 'pending' or x.source = 'staff')
      and x.note_waived is distinct from 'not_paid' and x.starts_at <= ${booking.startsAt}) end`,
  idempotencyKey: booking.idempotencyKey,
  createdAt: booking.createdAt,
};

export type NewBooking = {
  serviceId: string;
  staffId: string;
  startsAt: Date;
  endsAt: Date;
  source: BookingSource;
  followUp?: boolean;
  client: ClientContact | { id: string };
  idempotencyKey?: string | null;
  manageTokenHash?: string | null;
  notes?: string | null;
  formAnswers?: Record<string, string>;
  /** Set when the booking is paid online: how long the client has to pay, and to come back. */
  payment?: { status: PaymentStatus; dueAt: Date | null; resumeUntil: Date | null; amountPaise: number | null; slotReleased?: boolean };
  /** What the session costs (that therapist's price), kept for the booking list and reports. */
  pricePaise?: number | null;
  /** Spend the client's package session or wallet money on this booking, if they have any that applies. */
  credit?: { owes: boolean; pricePaise: number | null };
};

/** What creating a booking ended up as, after any credit was applied. */
export type CreatedBooking = { id: string; paidByCredit: boolean };

/** Why a write was refused by the database's own guards. */
export type WriteResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "slot_taken" | "held" | "hold_missing" | "duplicate_key" | "not_upcoming" };

/**
 * Serialises writes per staff member for the rest of the transaction. The exclusion constraint already
 * stops overlapping bookings; the lock also covers holds and buffers, which the constraint can't see.
 * Locks are taken in a fixed order so two transactions never wait on each other.
 */
async function lockStaff(tx: Tx, staffIds: string[], serviceId?: string) {
  for (const id of [...new Set(staffIds)].sort()) {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${id}, 0))`);
  }
  // Service caps cover different people too; use the same lock after the ordered staff locks.
  if (serviceId) await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${"service:" + serviceId}, 0))`);
}

/** Lock scheduling resources before booking rows, consistently with create/reschedule. */
export async function lockBookingTime(tx: Tx, id: string) {
  const [b] = await tx.select({ staffId: booking.staffId, serviceId: booking.serviceId }).from(booking).where(eq(booking.id, id));
  if (b) await lockStaff(tx, [b.staffId], b.serviceId);
}

/** Database write guard for the configured buffers and daily caps, after scheduling locks. */
async function capacityAvailable(tx: Tx, t: { staffId: string; serviceId: string; startsAt: Date; endsAt: Date; now: Date; excludeId?: string }) {
  const [rules] = await tx.select({ before: service.bufferBeforeMin, after: service.bufferAfterMin, max: service.maxPerDay }).from(service).where(eq(service.id, t.serviceId));
  const [firm] = await tx.select({ max: business.staffMaxPerDay, zone: business.timezone }).from(business).where(eq(business.id, 1));
  if (!rules || !firm) return false;
  const from = new Date(t.startsAt.getTime() - rules.before * 60_000);
  const to = new Date(t.endsAt.getTime() + rules.after * 60_000);
  const [busy] = await tx.select({ id: booking.id }).from(booking).innerJoin(service, eq(service.id, booking.serviceId)).where(and(
    eq(booking.staffId, t.staffId), ne(booking.status, "cancelled"), eq(booking.slotReleased, false),
    t.excludeId ? ne(booking.id, t.excludeId) : undefined,
    sql`${booking.startsAt} - make_interval(mins => ${service.bufferBeforeMin}) < ${to}`,
    sql`${booking.endsAt} + make_interval(mins => ${service.bufferAfterMin}) > ${from}`,
  )).limit(1);
  if (busy) return false;
  const [held] = await tx.select({ id: slotHold.id }).from(slotHold).where(and(eq(slotHold.staffId, t.staffId), gt(slotHold.releaseAt, t.now), lt(slotHold.startsAt, to), gt(slotHold.endsAt, from))).limit(1);
  if (held) return false;
  if (rules.max !== null || firm.max !== null) {
    const [count] = await tx.select({
      staff: sql<number>`count(*) filter (where ${booking.staffId} = ${t.staffId})::int`,
      service: sql<number>`count(*) filter (where ${booking.serviceId} = ${t.serviceId})::int`,
    }).from(booking).where(and(ne(booking.status, "cancelled"), eq(booking.slotReleased, false), t.excludeId ? ne(booking.id, t.excludeId) : undefined,
      sql`(${booking.startsAt} at time zone ${firm.zone})::date = (${t.startsAt.toISOString()}::timestamptz at time zone ${firm.zone})::date`));
    if ((firm.max !== null && count.staff >= firm.max) || (rules.max !== null && count.service >= rules.max)) return false;
  }
  return true;
}

/** Uses up the caller's hold (it must match the staff member and times) and checks nobody else holds the time. */
async function claimTime(tx: Tx, t: { staffId: string; startsAt: Date; endsAt: Date; holdTokenHash?: string | null; now: Date }) {
  if (t.holdTokenHash) {
    const used = await tx
      .delete(slotHold)
      .where(
        and(
          eq(slotHold.tokenHash, t.holdTokenHash),
          eq(slotHold.staffId, t.staffId),
          eq(slotHold.startsAt, t.startsAt),
          gt(slotHold.releaseAt, t.now),
        ),
      )
      .returning({ id: slotHold.id });
    if (!used.length) return "hold_missing" as const;
  }
  const [other] = await tx
    .select({ id: slotHold.id })
    .from(slotHold)
    .where(
      and(
        eq(slotHold.staffId, t.staffId),
        gt(slotHold.releaseAt, t.now),
        lt(slotHold.startsAt, t.endsAt),
        gt(slotHold.endsAt, t.startsAt),
      ),
    )
    .limit(1);
  return other ? ("held" as const) : null;
}

async function insertBooking(tx: Tx, b: NewBooking, extra: { rescheduledFromId?: string; paymentStatus?: PaymentStatus; amountPaise?: number | null; pricePaise?: number | null; followUpSource?: BookingDTO["followUpSource"] } = {}) {
  const clientId = "id" in b.client ? b.client.id : await upsertClient(tx, b.client);
  // Upsert locks the unique phone row, so concurrent bookings reuse one client. Check registration before this visit exists.
  const [existing] = await tx.select({ id: client.id }).from(client).where(and(eq(client.id, clientId), registeredClientWhere()));
  const followUpSource = extra.rescheduledFromId ? extra.followUpSource ?? null : b.followUp ? "staff" : existing ? "existing_client" : null;
  const [row] = await tx
    .insert(booking)
    .values({
      serviceId: b.serviceId,
      staffId: b.staffId,
      clientId,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      source: b.source,
      isFollowUp: followUpSource !== null,
      followUpSource,
      idempotencyKey: b.idempotencyKey ?? null,
      manageTokenHash: b.manageTokenHash ?? null,
      notes: b.notes ?? null,
      formAnswers: b.formAnswers ?? {},
      paymentStatus: b.payment?.status ?? extra.paymentStatus ?? "pending",
      paymentDueAt: b.payment?.dueAt ?? null,
      slotReleased: b.payment?.slotReleased ?? false,
      resumeUntil: b.payment?.resumeUntil ?? null,
      amountPaise: b.payment?.amountPaise ?? extra.amountPaise ?? null,
      pricePaise: b.pricePaise ?? extra.pricePaise ?? null,
      rescheduledFromId: extra.rescheduledFromId ?? null,
    })
    .returning({ id: booking.id });
  return row.id;
}

/**
 * Spends the client's credit on a booking that already exists in this transaction, and settles its payment:
 * fully covered means paid with no clock; partly covered leaves the remainder to pay.
 */
async function settleWithCredit(tx: Tx, bookingId: string, serviceId: string, credit: { owes: boolean; pricePaise: number | null }, now: Date) {
  const [row] = await tx.select({ clientId: booking.clientId }).from(booking).where(eq(booking.id, bookingId));
  const used = await applyCredits(tx, { bookingId, clientId: row.clientId, serviceId, ...credit, now });
  const covered = used.covered;
  if (covered) {
    // Nothing left to pay: the payment clock never starts.
    await tx.update(booking).set({ paymentStatus: "paid", paymentDueAt: null, resumeUntil: null, amountPaise: null }).where(eq(booking.id, bookingId));
  } else if ((used.creditsMilli > 0 || used.walletPaise > 0) && used.duePaise !== null) {
    // Credit paid part of it; what is left is paid in the normal way.
    await tx.update(booking).set({ amountPaise: used.duePaise }).where(eq(booking.id, bookingId));
  }
  return { used, covered };
}

/** Maps the database's refusals to a reason; anything else is a real error and is rethrown. */
function refusal(err: unknown): WriteResult<never> {
  const { code, constraint } = pgError(err);
  if (code === PG_EXCLUSION_VIOLATION) return { ok: false, reason: "slot_taken" };
  if (code === PG_UNIQUE_VIOLATION && constraint?.includes("idempotency")) return { ok: false, reason: "duplicate_key" };
  throw err;
}

class Refused extends Error {
  constructor(public readonly reason: Exclude<WriteResult<never>, { ok: true }>["reason"]) {
    super(reason);
  }
}

/** The receipt and its booking must settle inside the caller's transaction. */
export async function markBookingPaid(tx: Tx, id: string, audit: AuditEntry, now: Date): Promise<{ result: "cancelled" | "already" | "paid"; slotReleased: boolean }> {
  await lockBookingTime(tx, id);
  const [b] = await tx
    .select({ status: booking.status, paymentStatus: booking.paymentStatus, slotReleased: booking.slotReleased, staffId: booking.staffId, clientId: booking.clientId, serviceId: booking.serviceId, startsAt: booking.startsAt, endsAt: booking.endsAt })
    .from(booking)
    .where(eq(booking.id, id))
    .for("update");
  if (!b || b.status === "cancelled") return { result: "cancelled" as const, slotReleased: true };
  if (b.paymentStatus === "paid") return { result: "already" as const, slotReleased: b.slotReleased };
  let slotReleased = b.slotReleased;
  if (slotReleased && await capacityAvailable(tx, { ...b, now, excludeId: id })) {
    try {
      // A savepoint: if someone took the time meanwhile, only this step is undone.
      await tx.transaction((sp) => sp.update(booking).set({ slotReleased: false }).where(eq(booking.id, id)));
      slotReleased = false;
    } catch (err) {
      if (pgError(err).code !== PG_EXCLUSION_VIOLATION) throw err;
    }
  }
  await tx.update(booking).set({ paymentStatus: "paid", paymentDueAt: null }).where(eq(booking.id, id));
  if (!slotReleased) {
    await assignInitialTherapist(tx, b.clientId, b.staffId, now, audit);
  }
  await writeAudit(tx, { ...audit, details: { ...audit.details, timeKept: !slotReleased } });
  return { result: "paid" as const, slotReleased };

}

/**
 * What staff type into the Bookings search: part of a name, email or phone (any spacing, with or without +91), a client
 * ID (ML-CL-00355, 00355, 355) or a booking ID (BK-00059, 59, whatever the prefix).
 */
function searchWhere(raw: string): SQL {
  const text = raw.trim();
  const like = `%${text.replace(/[%_\\]/g, "\\$&")}%`;
  const digits = text.replace(/\D/g, "");
  const parts: SQL[] = [sql`${client.name} ilike ${like}`, sql`${client.email} ilike ${like}`, sql`${client.phoneE164} ilike ${like}`];
  const clientRef = /^ML-?CL-?(\d+)$/i.exec(text.replace(/\s+/g, ""));
  const bookingRef = /^[A-Za-z]{1,6}-?(\d+)$/.exec(text.replace(/\s+/g, ""));
  // An ID is not a phone number: only free digits are looked for in phones.
  if (digits.length >= 3 && !clientRef && !bookingRef) parts.push(sql`${client.phoneE164} like ${`%${digits}%`}`);
  const n = (v: string) => Number(v);
  if (clientRef) parts.push(sql`${client.number} = ${n(clientRef[1])}`);
  else if (bookingRef) parts.push(sql`${booking.number} = ${n(bookingRef[1])}`);
  else if (/^\d{1,9}$/.test(text)) parts.push(sql`${client.number} = ${n(text)}`, sql`${booking.number} = ${n(text)}`);
  return sql`(${sql.join(parts, sql` or `)})`;
}

export function createBookingsRepository(db: Db) {
  const base = () =>
    db
      .select(columns)
      .from(booking)
      .innerJoin(service, eq(service.id, booking.serviceId))
      .innerJoin(staff, eq(staff.id, booking.staffId))
      .innerJoin(client, eq(client.id, booking.clientId));

  async function findById(id: string): Promise<BookingDTO | null> {
    const [row] = await base().where(eq(booking.id, id));
    return row ?? null;
  }

  /** Runs `fn` in a transaction and turns guard failures into a WriteResult instead of an exception. */
  async function guarded<T>(fn: (tx: Tx) => Promise<T>): Promise<WriteResult<T>> {
    try {
      return { ok: true, value: await db.transaction(fn) };
    } catch (err) {
      if (err instanceof Refused) return { ok: false, reason: err.reason };
      return refusal(err);
    }
  }

  return {
    findById,

    /** Website checkouts by this phone still holding a time while they wait for payment. */
    async unpaidHolds(phoneE164: string, now: Date): Promise<number> {
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(booking)
        .innerJoin(client, eq(client.id, booking.clientId))
        .where(and(
          eq(client.phoneE164, phoneE164),
          eq(booking.status, "upcoming"),
          eq(booking.paymentStatus, "pending"),
          eq(booking.slotReleased, false),
          gt(booking.paymentDueAt, now),
        ));
      return row?.n ?? 0;
    },

    async findByIdempotencyKey(key: string): Promise<BookingDTO | null> {
      const [row] = await base().where(eq(booking.idempotencyKey, key));
      return row ?? null;
    },

    /** The price this person charges for the service, when it differs from the service's own. */
    async staffPrice(staffId: string, serviceId: string): Promise<number | null> {
      const [row] = await db
        .select({ p: staffService.pricePaise })
        .from(staffService)
        .where(and(eq(staffService.staffId, staffId), eq(staffService.serviceId, serviceId)));
      return row?.p ?? null;
    },

    async manageTokenHash(id: string): Promise<string | null> {
      const [row] = await db.select({ h: booking.manageTokenHash }).from(booking).where(eq(booking.id, id));
      return row?.h ?? null;
    },

    list(q: {
      statuses?: BookingStatus[];
      staffId?: string | null;
      clientId?: string | null;
      serviceId?: string | null;
      paymentStatus?: PaymentStatus | null;
      packageBalance?: "has" | "none" | null;
      phoneE164?: string | null;
      /** Client name, email or phone, a client ID (ML-CL-00355, 00355, 355) or a booking ID (BK-00059, 59). */
      search?: string | null;
      from?: Date | null;
      to?: Date | null;
      order?: "asc" | "desc";
      limit: number;
      confirmedOnly?: boolean;
    }): Promise<BookingDTO[]> {
      const where: (SQL | undefined)[] = [
        q.statuses?.length ? inArray(booking.status, q.statuses) : undefined,
        q.staffId ? eq(booking.staffId, q.staffId) : undefined,
        q.clientId ? eq(booking.clientId, q.clientId) : undefined,
        q.serviceId ? eq(booking.serviceId, q.serviceId) : undefined,
        q.paymentStatus ? eq(booking.paymentStatus, q.paymentStatus) : undefined,
        // Package sessions the client can still use: some credit left on a package that has not run out.
        q.packageBalance
          ? sql`${q.packageBalance === "has" ? sql`exists` : sql`not exists`} (select 1 from client_package cp where cp.client_id = ${booking.clientId} and cp.credits_left_milli > 0 and (cp.value_left_paise > 0 or cp.price_paise = 0) and (cp.expires_at is null or cp.expires_at > now()))`
          : undefined,
        q.phoneE164 ? eq(client.phoneE164, q.phoneE164) : undefined,
        q.search ? searchWhere(q.search) : undefined,
        q.from ? gte(booking.endsAt, q.from) : undefined,
        q.to ? lte(booking.startsAt, q.to) : undefined,
        // A client in the Bin is gone from every list.
        isNull(client.deletedAt),
        // Same rule as isConfirmedSession.
        q.confirmedOnly
          ? sql`not ${booking.slotReleased} and ${booking.paymentStatus} <> 'failed' and (${booking.paymentStatus} <> 'pending' or ${booking.source} = 'staff')`
          : undefined,
      ];
      return base()
        .where(and(...where))
        .orderBy(q.order === "desc" ? desc(booking.startsAt) : asc(booking.startsAt))
        .limit(q.limit);
    },

    /** Live bookings per staff member since `since`, and when each was last booked, for a fair pick. */
    async recentLoad(staffIds: string[], since: Date): Promise<Map<string, { count: number; lastStart: number }>> {
      const rows = staffIds.length
        ? await db
            .select({
              staffId: booking.staffId,
              count: sql<number>`count(*)::int`,
              last: sql<string | null>`max(${booking.startsAt})::text`,
            })
            .from(booking)
            .where(and(inArray(booking.staffId, staffIds), ne(booking.status, "cancelled"), eq(booking.slotReleased, false), gte(booking.startsAt, since)))
            .groupBy(booking.staffId)
        : [];
      return new Map(rows.map((r) => [r.staffId, { count: r.count, lastStart: r.last ? Date.parse(r.last) : 0 }]));
    },

    async create(b: NewBooking, opts: { holdTokenHash?: string | null; now: Date; assignTherapist?: boolean; audit: Omit<AuditEntry, "entityId"> }) {
      return guarded(async (tx) => {
        await lockStaff(tx, [b.staffId], b.serviceId);
        const blocked = await claimTime(tx, { ...b, holdTokenHash: opts.holdTokenHash, now: opts.now });
        if (blocked) throw new Refused(blocked);
        if (!await capacityAvailable(tx, { ...b, now: opts.now })) throw new Refused("slot_taken");
        const id = await insertBooking(tx, b);
        let paidByCredit = false;
        if (b.credit) paidByCredit = (await settleWithCredit(tx, id, b.serviceId, b.credit, opts.now)).covered;
        if (opts.assignTherapist || paidByCredit) {
          const [saved] = await tx.select({ clientId: booking.clientId }).from(booking).where(eq(booking.id, id));
          await assignInitialTherapist(tx, saved.clientId, b.staffId, opts.now, { ...opts.audit, entityId: id });
        }
        await writeAudit(tx, { ...opts.audit, entityId: id });
        return { id, paidByCredit } satisfies CreatedBooking;
      });
    },

    /**
     * Cancels the old booking and inserts the new one in one transaction. The old row is cancelled first,
     * so the overlap constraint doesn't see the booking clash with itself when it moves by a few minutes.
     */
    async reschedule(
      oldId: string,
      next: Omit<NewBooking, "client" | "source"> & { reason: string; cancelledBy: string },
      opts: { holdTokenHash?: string | null; now: Date; audit: AuditEntry },
    ) {
      return guarded(async (tx) => {
        let [old] = await tx
          .select({
            staffId: booking.staffId,
            clientId: booking.clientId,
            source: booking.source,
  isFollowUp: booking.isFollowUp,
  followUpSource: booking.followUpSource,
            manageTokenHash: booking.manageTokenHash,
            formAnswers: booking.formAnswers,
            paymentStatus: booking.paymentStatus,
            amountPaise: booking.amountPaise,
            pricePaise: booking.pricePaise,
            paymentDueAt: booking.paymentDueAt,
            resumeUntil: booking.resumeUntil,
            slotReleased: booking.slotReleased,
          })
          .from(booking)
          .where(eq(booking.id, oldId));
        if (!old) throw new Refused("not_upcoming");
        await lockStaff(tx, [old.staffId, next.staffId], next.serviceId);
        const [current] = await tx.select().from(booking).where(eq(booking.id, oldId)).for("update");
        if (!current) throw new Refused("not_upcoming");
        old = current;
        const cancelled = await tx
          .update(booking)
          .set({ status: "cancelled", cancellationReason: next.reason, cancelledBy: next.cancelledBy })
          .where(and(eq(booking.id, oldId), eq(booking.status, "upcoming")))
          .returning({ id: booking.id });
        if (!cancelled.length) throw new Refused("not_upcoming");
        await tx.delete(notification).where(and(eq(notification.bookingId, oldId), eq(notification.status, "queued")));
        const blocked = await claimTime(tx, { ...next, holdTokenHash: opts.holdTokenHash, now: opts.now });
        if (blocked) throw new Refused(blocked);
        if (!await capacityAvailable(tx, { ...next, now: opts.now, excludeId: oldId })) throw new Refused("slot_taken");
        const id = await insertBooking(
          tx,
          // The client keeps the same manage link for the moved booking.
          // The client's answers and what they have paid belong to the visit, not to the time slot, so they move too.
          { ...next, client: { id: old.clientId }, source: old.source, manageTokenHash: old.manageTokenHash, formAnswers: old.formAnswers,
            payment: { status: old.paymentStatus, dueAt: old.paymentDueAt, resumeUntil: old.resumeUntil, amountPaise: old.amountPaise, slotReleased: old.slotReleased } },
          { rescheduledFromId: oldId, paymentStatus: old.paymentStatus, amountPaise: old.amountPaise, pricePaise: old.pricePaise, followUpSource: old.followUpSource },
        );
        await moveCredits(tx, oldId, id);
        // Receipts belong to the visit; move them with it so the active booking/export has one payment history.
        await tx.update(payment).set({ bookingId: id }).where(eq(payment.bookingId, oldId));
        await writeAudit(tx, { ...opts.audit, details: { ...opts.audit.details, newBookingId: id } });
        return id;
      });
    },

    /** Only an upcoming booking can be cancelled; the status check in the UPDATE makes a double cancel a no-op. */
    async cancel(id: string, data: { reason: string | null; cancelledBy: string; now: Date }, audit: AuditEntry) {
      return guarded(async (tx) => {
        const rows = await tx
          .update(booking)
          .set({ status: "cancelled", cancellationReason: data.reason, cancelledBy: data.cancelledBy })
          .where(and(eq(booking.id, id), eq(booking.status, "upcoming")))
          .returning({ id: booking.id });
        if (!rows.length) throw new Refused("not_upcoming");
        // Reminders for a cancelled booking must never go out.
        await tx.delete(notification).where(and(eq(notification.bookingId, id), eq(notification.status, "queued")));
        // A cancelled booking gives back whatever it was paid with.
        const back = await returnCredits(tx, id, data.now);
        await writeAudit(tx, { ...audit, details: { ...audit.details, creditReturned: back } });
        return id;
      });
    },

    /** The QR of this unpaid desk booking sells a package: its price becomes the amount due. */
    async setPackageSale(id: string, packageId: string, pricePaise: number, audit: AuditEntry) {
      return db.transaction(async (tx) => {
        const rows = await tx.update(booking).set({ packageToSellId: packageId, amountPaise: pricePaise })
          .where(and(eq(booking.id, id), eq(booking.paymentStatus, "pending"), isNull(booking.packageSoldAt))).returning({ id: booking.id });
        if (rows.length) await writeAudit(tx, audit);
        return rows.length > 0;
      });
    },

    /** Pending case notes: this held session's note will never come (the psychologist left, or the client didn't pay). */
    async waiveNote(id: string, reason: "psychologist_left" | "not_paid", audit: AuditEntry) {
      return db.transaction(async (tx) => {
        const rows = await tx.update(booking).set({ noteWaived: reason }).where(eq(booking.id, id)).returning({ id: booking.id });
        if (rows.length) await writeAudit(tx, audit);
        return rows.length > 0;
      });
    },

    async setStatus(
      id: string,
      status: "completed" | "no_show" | "upcoming",
      from: BookingStatus[],
      noShowBy: NoShowBy | null,
      audit: AuditEntry,
      now: Date = new Date(),
    ) {
      return guarded(async (tx) => {
        const [before] = await tx.select({ status: booking.status, noShowBy: booking.noShowBy }).from(booking).where(eq(booking.id, id)).for("update");
        if (before?.status === "no_show" && before.noShowBy === "staff" && !(status === "no_show" && noShowBy === "staff")) {
          await restoreReturnedCredits(tx, id);
        }
        const rows = await tx
          .update(booking)
          // The database only allows "no_show_by" on a no-show, so every other status clears it.
          .set({ status, noShowBy: status === "no_show" ? noShowBy : null })
          .where(and(eq(booking.id, id), inArray(booking.status, from)))
          .returning({ id: booking.id });
        if (!rows.length) throw new Refused("not_upcoming");
        // The client missing it keeps the credit used; if the staff member missed it, the client gets it back.
        const back = status === "no_show" && noShowBy === "staff" ? await returnCredits(tx, id, now) : null;
        await writeAudit(tx, back ? { ...audit, details: { ...audit.details, creditReturned: back } } : audit);
        return id;
      });
    },

    /**
     * Online bookings whose 10 minutes ran out: the payment fails and the time goes back on offer.
     * Done in one statement so two workers can't both claim the same booking.
     */
    async expirePending(now: Date): Promise<string[]> {
      return db.transaction(async (tx) => {
        const rows = await tx
          .update(booking)
          .set({ paymentStatus: "failed", slotReleased: true })
          .where(and(eq(booking.status, "upcoming"), eq(booking.paymentStatus, "pending"), lte(booking.paymentDueAt, now)))
          .returning({ id: booking.id });
        for (const r of rows) await writeAudit(tx, { actor: {}, action: "payment_expired", entity: "booking", entityId: r.id });
        return rows.map((r) => r.id);
      });
    },

    /** Unpaid online bookings the client didn't come back to within 24 hours are cancelled. Paid ones are never touched. */
    async cancelUnpaid(now: Date): Promise<string[]> {
      return db.transaction(async (tx) => {
        const rows = await tx
          .update(booking)
          .set({ status: "cancelled", cancellationReason: "Payment was not completed within 24 hours", cancelledBy: "system", slotReleased: true })
          .where(and(eq(booking.status, "upcoming"), inArray(booking.paymentStatus, ["pending", "failed"]), lte(booking.resumeUntil, now)))
          .returning({ id: booking.id });
        for (const r of rows) {
          // Wallet money or a session held for a booking nobody paid the rest of goes back to the client.
          await returnCredits(tx, r.id, now);
          await writeAudit(tx, { actor: {}, action: "payment_timeout_cancel", entity: "booking", entityId: r.id });
        }
        return rows.map((r) => r.id);
      });
    },

    /**
     * Records a payment. If the time had been given back, it is taken again when nobody else has it;
     * otherwise the booking stays paid with its time released, and the client is asked to choose a new one.
     */
    async markPaid(id: string, audit: AuditEntry, now = new Date()) {
      return db.transaction(tx => markBookingPaid(tx, id, audit, now));
    },

    /**
     * Takes a time for a booking whose time was given back, at the same time or a new one. With `pay`, the
     * booking goes back to "payment pending" for another 10 minutes.
     */
    async reclaim(
      id: string,
      t: { staffId: string; startsAt: Date; endsAt: Date; pay: { dueAt: Date } | null },
      opts: { now: Date; audit: AuditEntry },
    ) {
      return guarded(async (tx) => {
        const [original] = await tx.select({ staffId: booking.staffId, serviceId: booking.serviceId }).from(booking).where(eq(booking.id, id));
        if (!original) throw new Refused("not_upcoming");
        await lockStaff(tx, [original.staffId, t.staffId], original.serviceId);
        const [b] = await tx.select({ staffId: booking.staffId, clientId: booking.clientId, status: booking.status }).from(booking).where(eq(booking.id, id)).for("update");
        if (!b || b.status !== "upcoming") throw new Refused("not_upcoming");
        if (b.staffId !== original.staffId || !await capacityAvailable(tx, { ...t, serviceId: original.serviceId, now: opts.now, excludeId: id })) throw new Refused("slot_taken");
        const blocked = await claimTime(tx, { staffId: t.staffId, startsAt: t.startsAt, endsAt: t.endsAt, now: opts.now });
        if (blocked) throw new Refused(blocked);
        await tx
          .update(booking)
          .set({
            staffId: t.staffId,
            startsAt: t.startsAt,
            endsAt: t.endsAt,
            slotReleased: false,
            ...(t.pay ? { paymentStatus: "pending" as const, paymentDueAt: t.pay.dueAt } : {}),
          })
          .where(eq(booking.id, id));
        if (!t.pay) await assignInitialTherapist(tx, b.clientId, t.staffId, opts.now, opts.audit);
        await writeAudit(tx, opts.audit);
        return id;
      });
    },

    /**
     * Pays an existing, unpaid booking with the client's credit (for a package or wallet money added after the
     * booking was made). Refused unless the booking is upcoming, unpaid, still holds its time, and has used no credit yet.
     */
    async useCredit(
      id: string,
      opts: { now: Date; audit: AuditEntry },
    ): Promise<WriteResult<{ covered: boolean; taken: Allocation; wasOnline: boolean }>> {
      return guarded(async (tx) => {
        const [b] = await tx
          .select({
            clientId: booking.clientId,
            status: booking.status,
            paymentStatus: booking.paymentStatus,
            slotReleased: booking.slotReleased,
            serviceId: booking.serviceId,
            staffId: booking.staffId,
            amountPaise: booking.amountPaise,
            resumeUntil: booking.resumeUntil,
            creditMilli: booking.creditMilli,
            creditPaise: booking.creditPaise,
          })
          .from(booking)
          .where(eq(booking.id, id))
          .for("update");
        if (!b || b.status !== "upcoming" || b.slotReleased || !["pending", "failed"].includes(b.paymentStatus) || b.creditMilli > 0 || b.creditPaise > 0) {
          throw new Refused("not_upcoming");
        }
        // Client before balances, matching new-booking credit allocation, so assignment cannot invert lock order.
        await tx.select({ id: client.id }).from(client).where(eq(client.id, b.clientId)).for("update");
        const { used, covered } = await settleWithCredit(tx, id, b.serviceId, { owes: true, pricePaise: b.amountPaise }, opts.now);
        if (covered) await assignInitialTherapist(tx, b.clientId, b.staffId, opts.now, opts.audit);
        await writeAudit(tx, { ...opts.audit, details: { ...opts.audit.details, taken: used, covered } });
        return { covered, taken: used, wasOnline: b.resumeUntil !== null };
      });
    },

    /** A client's bookings that still need something from them: pay, resume, or choose a new time. */
    listResumable(phoneE164: string, now: Date): Promise<BookingDTO[]> {
      return base()
        .where(
          and(
            eq(client.phoneE164, phoneE164),
            eq(booking.status, "upcoming"),
            or(
              and(inArray(booking.paymentStatus, ["pending", "failed"]), gt(booking.resumeUntil, now)),
              and(eq(booking.paymentStatus, "paid"), eq(booking.slotReleased, true)),
            ),
          ),
        )
        .orderBy(asc(booking.startsAt));
    },

    /** Staff change how this booking's meeting works. `undefined` leaves a field as it is. */
    async setMeeting(
      id: string,
      patch: { meetingUrl?: string | null; meetingSource?: "google" | "manual" | null; meetingOverride?: "on" | "off" | null },
      audit: AuditEntry,
    ) {
      await db.transaction(async (tx) => {
        await tx.update(booking).set(patch).where(eq(booking.id, id));
        await writeAudit(tx, audit);
      });
    },

    /** Highest booking number so far, to show the admin what the next ID will look like. */
    async latestNumber(): Promise<number> {
      const [row] = await db.select({ n: sql<number>`coalesce(max(${booking.number}), 0)::int` }).from(booking);
      return row.n;
    },

    async setPayment(id: string, status: PaymentStatus, audit: AuditEntry) {
      await db.transaction(async (tx) => {
        await tx.update(booking).set({ paymentStatus: status }).where(eq(booking.id, id));
        await writeAudit(tx, audit);
      });
    },

    async updateNotes(id: string, notes: string | null, audit: AuditEntry) {
      await db.transaction(async (tx) => {
        await tx.update(booking).set({ notes }).where(eq(booking.id, id));
        await writeAudit(tx, audit);
      });
    },

    /** A short hold on a time while the client finishes the website form. */
    async createHold(h: { staffId: string; serviceId: string; startsAt: Date; endsAt: Date; tokenHash: string; releaseAt: Date; now: Date }) {
      return guarded(async (tx) => {
        await lockStaff(tx, [h.staffId], h.serviceId);
        const blocked = await claimTime(tx, { ...h, holdTokenHash: null });
        if (blocked) throw new Refused(blocked);
        if (!await capacityAvailable(tx, h)) throw new Refused("slot_taken");
        const [clash] = await tx
          .select({ id: booking.id })
          .from(booking)
          .where(and(eq(booking.staffId, h.staffId), ne(booking.status, "cancelled"), eq(booking.slotReleased, false), lt(booking.startsAt, h.endsAt), gt(booking.endsAt, h.startsAt)))
          .limit(1);
        if (clash) throw new Refused("slot_taken");
        await tx.insert(slotHold).values({
          staffId: h.staffId,
          serviceId: h.serviceId,
          startsAt: h.startsAt,
          endsAt: h.endsAt,
          tokenHash: h.tokenHash,
          releaseAt: h.releaseAt,
        });
        return h.tokenHash;
      });
    },

    async findHold(tokenHash: string, now: Date) {
      const [row] = await db
        .select({ staffId: slotHold.staffId, serviceId: slotHold.serviceId, startsAt: slotHold.startsAt })
        .from(slotHold)
        .where(and(eq(slotHold.tokenHash, tokenHash), gt(slotHold.releaseAt, now)));
      return row ?? null;
    },

    async releaseHold(tokenHash: string) {
      await db.delete(slotHold).where(eq(slotHold.tokenHash, tokenHash));
    },

    /** Cleanup for expired holds; queries already ignore them, this just keeps the table small. */
    async deleteExpiredHolds(now: Date): Promise<number> {
      const rows = await db.delete(slotHold).where(lte(slotHold.releaseAt, now)).returning({ id: slotHold.id });
      return rows.length;
    },
  };
}

export type BookingsRepository = ReturnType<typeof createBookingsRepository>;

