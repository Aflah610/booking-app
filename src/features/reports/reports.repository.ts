import { paymentAncestors } from "@/features/payments/payments.repository";
import { registeredClientWhere } from "@/features/clients/clients.repository";
import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "@/db";
import { booking, client, service, staff } from "@/db/schema";

export type ReportRange = { from: Date; to: Date; timeZone: string };

/** A client whose therapy with a psychologist ended, and after how many sessions. */
export type TherapyExit = {
  staffId: string; staffName: string; clientId: string; clientName: string; clientNumber: number;
  endedAt: Date; reason: "terminated" | "not_responding" | "quit"; note: string | null; sessions: number; lastSessionAt: Date | null;
};

/** One held session in a month, with its place among this psychologist's sessions with this client that month. */
export type IncentiveSession = {
  staffId: string; staffName: string; clientId: string; clientName: string; clientNumber: number;
  bookingNumber: number; serviceName: string; startsAt: Date; nth: number;
};

export type StatusCounts = { total: number; scheduled: number; completed: number; cancelled: number; noShow: number };
export type ReportDTO = {
  totals: StatusCounts & { noShowByClient: number; noShowByStaff: number; paid: number; paymentPending: number; paymentFailed: number; online: number };
  byService: ({ id: string; name: string } & StatusCounts)[];
  byStaff: ({ id: string; name: string } & StatusCounts)[];
  /** Bookings per local day, oldest first, with empty days filled in by the service. */
  perDay: { date: string; count: number }[];
};

export type ExportRow = {
  reference: number;
  startsAt: Date;
  endsAt: Date;
  service: string;
  staff: string;
  client: string;
  phone: string;
  email: string | null;
  status: string;
  payment: string;
  noShowBy: string | null;
  source: string;
  notes: string | null;
  answers: Record<string, string>;
  amountDuePaise: number | null;
  amountPaidPaise: number | null;
  razorpayPaymentId: string | null;
  paidAt: Date | null;
};

const counts = {
  total: sql<number>`count(*)::int`,
  scheduled: sql<number>`count(*) filter (where ${booking.status} = 'upcoming')::int`,
  completed: sql<number>`count(*) filter (where ${booking.status} = 'completed')::int`,
  cancelled: sql<number>`count(*) filter (where ${booking.status} = 'cancelled')::int`,
  noShow: sql<number>`count(*) filter (where ${booking.status} = 'no_show')::int`,
};

export function createReportsRepository(db: Db) {
  const inRange = (r: ReportRange) => and(gte(booking.startsAt, r.from), lt(booking.startsAt, r.to));

  return {
    async summary(r: ReportRange): Promise<Omit<ReportDTO, "perDay"> & { perDay: Map<string, number> }> {
      const [[totals], byService, byStaff, days] = await Promise.all([
        db
          .select({
            ...counts,
            noShowByClient: sql<number>`count(*) filter (where ${booking.noShowBy} = 'client')::int`,
            noShowByStaff: sql<number>`count(*) filter (where ${booking.noShowBy} = 'staff')::int`,
            paid: sql<number>`count(*) filter (where ${booking.paymentStatus} = 'paid' and ${booking.status} <> 'cancelled')::int`,
            paymentPending: sql<number>`count(*) filter (where ${booking.paymentStatus} = 'pending' and ${booking.status} <> 'cancelled')::int`,
            paymentFailed: sql<number>`count(*) filter (where ${booking.paymentStatus} = 'failed' and ${booking.status} <> 'cancelled')::int`,
            online: sql<number>`count(*) filter (where ${booking.source} = 'web')::int`,
          })
          .from(booking)
          .where(inRange(r)),
        db
          .select({ id: service.id, name: service.name, ...counts })
          .from(booking)
          .innerJoin(service, eq(service.id, booking.serviceId))
          .where(inRange(r))
          .groupBy(service.id, service.name)
          .orderBy(sql`count(*) desc`, asc(service.name)),
        db
          .select({ id: staff.id, name: staff.name, ...counts })
          .from(booking)
          .innerJoin(staff, eq(staff.id, booking.staffId))
          .where(inRange(r))
          .groupBy(staff.id, staff.name)
          .orderBy(sql`count(*) desc`, asc(staff.name)),
        // Cancelled bookings are left out of the daily chart: it shows how busy the diary was.
        db
          .select({
            day: sql<string>`to_char(${booking.startsAt} at time zone ${r.timeZone}, 'YYYY-MM-DD')`,
            n: sql<number>`count(*)::int`,
          })
          .from(booking)
          .where(and(inRange(r), sql`${booking.status} <> 'cancelled'`))
          .groupBy(sql`1`),
      ]);
      return { totals, byService, byStaff, perDay: new Map(days.map((d) => [d.day, d.n])) };
    },

    async exportBookings(r: ReportRange): Promise<ExportRow[]> {
      return db
        .select({
          reference: booking.number,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          service: service.name,
          staff: staff.name,
          client: client.name,
          phone: client.phoneE164,
          email: client.email,
          status: booking.status,
          payment: booking.paymentStatus,
          noShowBy: booking.noShowBy,
          source: booking.source,
          notes: booking.notes,
          answers: booking.formAnswers,
          amountDuePaise: booking.amountPaise,
          amountPaidPaise: sql<number | null>`(select sum(p.amount_paise)::int from payment p where p.booking_id in (${paymentAncestors(booking.id)}) and p.status = 'paid' and not exists (select 1 from booking moved where moved.rescheduled_from_id = ${booking.id}))`,
          razorpayPaymentId: sql<string | null>`(select p.razorpay_payment_id from payment p where p.booking_id in (${paymentAncestors(booking.id)}) and p.status = 'paid' and not exists (select 1 from booking moved where moved.rescheduled_from_id = ${booking.id}) order by p.paid_at desc limit 1)`,
          paidAt: sql<Date | null>`(select max(p.paid_at) from payment p where p.booking_id in (${paymentAncestors(booking.id)}) and p.status = 'paid' and not exists (select 1 from booking moved where moved.rescheduled_from_id = ${booking.id}))`,
        })
        .from(booking)
        .innerJoin(service, eq(service.id, booking.serviceId))
        .innerJoin(staff, eq(staff.id, booking.staffId))
        .innerJoin(client, eq(client.id, booking.clientId))
        .where(inRange(r))
        .orderBy(asc(booking.startsAt))
        .limit(20_000);
    },

    /**
     * Held sessions in the window (over, not cancelled or missed, a real paid or desk session, not marked unpaid), each
     * numbered within its psychologist and client. A client moved to another psychologist starts again at 1 with them.
     */
    async incentiveSessions(r: ReportRange): Promise<IncentiveSession[]> {
      const rows = await db.execute(sql`
        select b.staff_id as "staffId", st.name as "staffName", b.client_id as "clientId", c.name as "clientName",
          c.number as "clientNumber", b.number as "bookingNumber", sv.name as "serviceName", b.starts_at as "startsAt",
          row_number() over (partition by b.staff_id, b.client_id order by b.starts_at)::int as nth
        from booking b
        join staff st on st.id = b.staff_id
        join client c on c.id = b.client_id
        join service sv on sv.id = b.service_id
        where b.starts_at >= ${r.from} and b.starts_at < ${r.to} and b.ends_at <= now()
          and b.status not in ('cancelled', 'no_show') and not b.slot_released
          and b.payment_status <> 'failed' and (b.payment_status <> 'pending' or b.source = 'staff')
          and b.note_waived is distinct from 'not_paid'
        order by st.name, c.name, b.starts_at`);
      return (rows.rows as IncentiveSession[]).map((x) => ({ ...x, startsAt: new Date(x.startsAt) }));
    },

    /**
     * Clients whose therapy with a psychologist ended (End therapy) in the window: why, and how many sessions they had
     * with that psychologist before stopping (held sessions in that period, as everywhere else).
     */
    async therapyExits(r: { from: Date; to: Date }): Promise<TherapyExit[]> {
      const rows = await db.execute(sql`
        select ct.staff_id as "staffId", st.name as "staffName", ct.client_id as "clientId", c.name as "clientName",
          c.number as "clientNumber", ct.ends_at as "endedAt", ct.exit_reason as "reason", ct.exit_note as "note",
          (select count(*)::int from booking b where b.client_id = ct.client_id and b.staff_id = ct.staff_id
            and b.starts_at >= ct.starts_at and b.starts_at < ct.ends_at and b.ends_at <= ct.ends_at
            and b.status not in ('cancelled', 'no_show') and not b.slot_released
            and b.payment_status <> 'failed' and (b.payment_status <> 'pending' or b.source = 'staff')
            and b.note_waived is distinct from 'not_paid') as sessions,
          (select max(b.starts_at) from booking b where b.client_id = ct.client_id and b.staff_id = ct.staff_id
            and b.status not in ('cancelled', 'no_show') and b.starts_at < ct.ends_at) as "lastSessionAt"
        from client_therapist ct
        join staff st on st.id = ct.staff_id
        join client c on c.id = ct.client_id
        where ct.exit_reason is not null and ct.ends_at >= ${r.from} and ct.ends_at < ${r.to}
        order by st.name, ct.ends_at desc`);
      return (rows.rows as TherapyExit[]).map((x) => ({ ...x, endedAt: new Date(x.endedAt), lastSessionAt: x.lastSessionAt ? new Date(x.lastSessionAt) : null }));
    },

    async exportClients() {
      return db
        .select({
          name: client.name,
          phone: client.phoneE164,
          email: client.email,
          whatsappOptIn: client.whatsappOptIn,
          bookings: sql<number>`(select count(*)::int from booking b where b.client_id = ${client.id} and b.status <> 'cancelled')`,
          lastVisit: sql<Date | null>`(select max(b.starts_at) from booking b where b.client_id = ${client.id} and b.status in ('completed'))`,
          notes: client.notes,
          createdAt: client.createdAt,
        })
        .from(client)
        .where(registeredClientWhere())
        .orderBy(asc(client.name))
        .limit(20_000);
    },
  };
}

export type ReportsRepository = ReturnType<typeof createReportsRepository>;
