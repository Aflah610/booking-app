import { sql } from "drizzle-orm";
import { AFFECT, CASE_STATUS, COOPERATION, DELIVERY, INSIGHT, JUDGEMENT, ONSET, PART_OF_DAY, PROGRESS, RAPPORT, RESPONSE, RISK, SEVERITY } from "../features/case-history/choices";
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// Every timestamp is stored in UTC (timestamptz). Staff carry their own time zone.
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const staffRole = pgEnum("staff_role", ["admin", "manager", "staff"]);
export const bookingStatus = pgEnum("booking_status", ["upcoming", "completed", "cancelled", "no_show"]);
export const paymentStatus = pgEnum("payment_status", ["pending", "paid", "failed", "not_required"]);
export const noShowBy = pgEnum("no_show_by", ["client", "staff"]);
export const bookingSource = pgEnum("booking_source", ["web", "staff"]);
export const notificationChannel = pgEnum("notification_channel", ["whatsapp", "email"]);
export const notificationStatus = pgEnum("notification_status", ["queued", "sent", "delivered", "failed"]);
export const workflowTrigger = pgEnum("workflow_trigger", [
  "booked", "rescheduled", "cancelled", "completed", "no_show", "appointment_start", "appointment_end", "payment_success", "payment_failed",
]);
export const workflowTiming = pgEnum("workflow_timing", ["immediately", "before", "after"]);
export const workflowChannel = pgEnum("workflow_channel", ["email", "whatsapp", "webhook"]);
export const workflowRunStatus = pgEnum("workflow_run_status", ["queued", "sent", "failed", "skipped", "cancelled"]);

/** Days the whole firm is closed (public holidays, a team day). Every staff member is unavailable that date. */
export const holiday = pgTable("holiday", {
  id: uuid("id").primaryKey().defaultRandom(),
  date: date("date", { mode: "string" }).notNull().unique(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/** Single-row business settings. */
export const business = pgTable("business", {
  id: smallint("id").primaryKey().default(1),
  name: text("name").notNull().default("My firm"),
  // The firm is in India; IANA zone and ISO 4217 currency.
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  currency: text("currency").notNull().default("INR"),
  bookingPrefix: text("booking_prefix").notNull().default("BK-"),
  slotIntervalMin: integer("slot_interval_min").notNull().default(30),
  minNoticeMin: integer("min_notice_min").notNull().default(60),
  maxNoticeDays: integer("max_notice_days").notNull().default(60),
  clientCutoffMin: integer("client_cutoff_min").notNull().default(24 * 60),
  /** Most sessions one person takes in a day, across all services; null = no limit. */
  staffMaxPerDay: integer("staff_max_per_day"),
  /** Look of the public booking page. */
  logoUrl: text("logo_url"),
  brandColor: text("brand_color").notNull().default("#000000"),
  welcomeText: text("welcome_text"),
  /** Page on the firm's website where a client finishes an unpaid booking; used in "complete your payment" messages. */
  resumeUrl: text("resume_url"),
  /** When on, website bookings of priced services are held for 10 minutes until the website reports a payment. */
  onlinePayment: boolean("online_payment").notNull().default(false),
  /** Online sessions: services marked "Google Meet" get a Meet link in the therapist's calendar event. */
  meetEnabled: boolean("meet_enabled").notNull().default(false),
  /**
   * Whose connected Google Calendar makes the events and Meet links for staff who haven't connected their own.
   * Deliberately no foreign key: one would make every truncate of staff also empty this settings row.
   */
  meetStaffId: uuid("meet_staff_id"),
  /** Emails use the branded design (logo, green and gold) instead of plain text. */
  emailBranded: boolean("email_branded").notNull().default(true),
  /** The WhatsApp number new leads come in on, connected from Settings > WhatsApp (Meta's embedded sign-up). */
  whatsappWabaId: text("whatsapp_waba_id"),
  whatsappPhoneNumberId: text("whatsapp_phone_number_id"),
  whatsappConnectedAt: timestamp("whatsapp_connected_at", { withTimezone: true }),
  /** The number automatic messages (reminders, confirmations) are sent from; the CCD answers replies on it. */
  whatsappMsgWabaId: text("whatsapp_msg_waba_id"),
  whatsappMsgPhoneNumberId: text("whatsapp_msg_phone_number_id"),
  whatsappMsgConnectedAt: timestamp("whatsapp_msg_connected_at", { withTimezone: true }),
  updatedAt: updatedAt(),
}, (t) => [
  check("business_single_row", sql`${t.id} = 1`),
  check("whatsapp_distinct_numbers", sql`${t.whatsappPhoneNumberId} IS NULL OR ${t.whatsappMsgPhoneNumberId} IS NULL OR ${t.whatsappPhoneNumberId} <> ${t.whatsappMsgPhoneNumberId}`),
]);

export const staff = pgTable("staff", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  role: staffRole("role").notNull().default("staff"),
  /** What they may do in the app (admin, manager, psychologist, bde, ccd); see features/access/permissions.ts. */
  accessRole: text("access_role").$type<"admin" | "manager" | "psychologist" | "bde" | "ccd">().notNull().default("psychologist"),
  /** Profession shown beside their name; null = not set. The allowed values live in DESIGNATIONS (staff.dto.ts). */
  designation: text("designation").$type<"Psychiatrist" | "Psychologist" | "Nutritionist" | "Sales Executive" | "Consultation Coordinator">(),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  active: boolean("active").notNull().default(true),
  /** May read and write every client's clinical record, not only the clients they treat. */
  clinicalAdmin: boolean("clinical_admin").notNull().default(false),
  /** Their WhatsApp number, for session notices and reminders sent to staff; null = email only. */
  phoneE164: text("phone_e164"),
  /** Sales executives switch this off when they stop taking leads (break, end of shift); new leads skip them. */
  leadsOnline: boolean("leads_online").notNull().default(true),
  leadsOnlineChangedAt: timestamp("leads_online_changed_at", { withTimezone: true }),
  /** scrypt hash for email-and-password sign-in; null = this person signs in with Google or Zoho only. */
  passwordHash: text("password_hash"),
  /** SHA-256 of the one-time "forgot password" link's token (the token itself is only ever in the email), and when the link stops working. */
  resetTokenHash: text("reset_token_hash"),
  resetExpiresAt: timestamp("reset_expires_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("staff_email_lower_idx").on(sql`lower(${t.email})`)]);

export const service = pgTable("service", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  durationMin: integer("duration_min").notNull(),
  bufferBeforeMin: integer("buffer_before_min").notNull().default(0),
  bufferAfterMin: integer("buffer_after_min").notNull().default(0),
  priceDisplay: text("price_display"),
  /** Amount charged online, in paise (derived from the price). Null = nothing to pay online. */
  pricePaise: integer("price_paise"),
  // Per-service overrides of the business defaults (null = use the business setting).
  slotIntervalMin: integer("slot_interval_min"),
  minNoticeMin: integer("min_notice_min"),
  maxNoticeDays: integer("max_notice_days"),
  /** Most bookings of this service the firm takes on one day; null = no limit. */
  maxPerDay: integer("max_per_day"),
  /** Where it happens: an address or a meeting link. Shown to the client and in calendar invites. */
  location: text("location"),
  /** Where the session happens. "google_meet" gets a Meet link (if the firm and the therapist have it switched on). */
  meetingType: text("meeting_type").$type<"in_person" | "google_meet">().notNull().default("in_person"),
  /** Extra questions on the booking form: [{ id, label, type, required, options? }]. */
  questions: jsonb("questions").$type<{ id: string; label: string; type: "text" | "longtext" | "choice"; required: boolean; options?: string[] }[]>().notNull().default(sql`'[]'::jsonb`),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("service_duration_positive", sql`${t.durationMin} > 0`),
  check("service_buffers_non_negative", sql`${t.bufferBeforeMin} >= 0 and ${t.bufferAfterMin} >= 0`),
]);

export const staffService = pgTable("staff_service", {
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").notNull().references(() => service.id, { onDelete: "cascade" }),
  /** This person's own price for the service, in paise (a therapist charging ₹5,000 where the service says ₹1,000). Null = the service's price. */
  pricePaise: integer("price_paise"),
}, (t) => [primaryKey({ columns: [t.staffId, t.serviceId] }), index("staff_service_service_idx").on(t.serviceId)]);

/** Weekly pattern in the staff member's own time zone. Several rows per day allowed. weekday: 0 = Sunday. */
export const workingHours = pgTable("working_hours", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  weekday: smallint("weekday").notNull(),
  startTime: time("start_time").notNull(),
  endTime: time("end_time").notNull(),
}, (t) => [
  index("working_hours_staff_idx").on(t.staffId),
  check("working_hours_weekday_range", sql`${t.weekday} between 0 and 6`),
  check("working_hours_start_before_end", sql`${t.startTime} < ${t.endTime}`),
]);

/** Holidays, leave, sick days and blocked time. */
export const timeOff = pgTable("time_off", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  reason: text("reason"),
  createdAt: createdAt(),
}, (t) => [
  index("time_off_staff_range_idx").on(t.staffId, t.startsAt),
  check("time_off_start_before_end", sql`${t.startsAt} < ${t.endsAt}`),
]);

/**
 * Hours for one specific date that replace the weekly pattern for that date (in the staff member's zone).
 * Several rows per date allowed. A row with no times means "not working that day".
 */
export const dateOverride = pgTable("date_override", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  startTime: time("start_time"),
  endTime: time("end_time"),
  createdAt: createdAt(),
}, (t) => [
  index("date_override_staff_date_idx").on(t.staffId, t.date),
  check(
    "date_override_times",
    sql`(${t.startTime} is null and ${t.endTime} is null) or (${t.startTime} < ${t.endTime})`,
  ),
]);

export const calendarConnection = pgTable("calendar_connection", {
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  encryptedTokens: text("encrypted_tokens").notNull(),
  /** The Google account that was connected, shown so staff know which calendar this is. */
  accountEmail: text("account_email"),
  /** Write this person's bookings into their calendar. */
  pushBookings: boolean("push_bookings").notNull().default(true),
  /** Add the client as a guest on the event, so Google emails them an invitation and adds it to their calendar. */
  inviteClients: boolean("invite_clients").notNull().default(false),
  /** Treat events in their calendar as busy time, so clients can't book over them. */
  blockBusy: boolean("block_busy").notNull().default(true),
  /** Create a Google Meet link on events for online sessions. */
  createMeetLinks: boolean("create_meet_links").notNull().default(true),
  /** The calendar we read busy times from and write bookings to. */
  calendarId: text("calendar_id").notNull().default("primary"),
  /** Provider's incremental sync token, so each sync only fetches changes. */
  syncCursor: text("sync_cursor"),
  /** Push-notification channel; renewed by a scheduled job before it expires. */
  channelId: text("channel_id"),
  channelResourceId: text("channel_resource_id"),
  channelExpiresAt: timestamp("channel_expires_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  errorCount: integer("error_count").notNull().default(0),
  lastError: text("last_error"),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.staffId, t.provider] }), uniqueIndex("calendar_connection_channel_idx").on(t.channelId)]);

/** Busy times copied from a staff member's external calendar, so slot requests never wait on Google. */
export const calendarBusy = pgTable("calendar_busy", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  externalId: text("external_id").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("calendar_busy_external_idx").on(t.staffId, t.provider, t.externalId),
  index("calendar_busy_staff_range_idx").on(t.staffId, t.startsAt),
  check("calendar_busy_start_before_end", sql`${t.startsAt} < ${t.endsAt}`),
]);

/** A staff member's own settings for how screens look, such as which columns a list shows. Key and value are the screen's business. */
export const staffPreference = pgTable("staff_preference", {
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.staffId, t.key] })]);

/** Personal data about clients lives only here. */
export const client = pgTable("client", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  phoneE164: text("phone_e164").notNull().unique(),
  /**
   * The phone exactly as MCH had it, for the few MCH clients whose number was shared or unreadable. Their phone_e164
   * is then a placeholder (+9100…) that no phone can have, so nothing is ever sent or logged in on it; staff see this text.
   */
  phoneAsEntered: text("phone_as_entered"),
  email: text("email"),
  whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
  notes: text("notes"),
  /** The short running number staff quote, shown as CL-00142. */
  number: integer("number").generatedByDefaultAsIdentity().notNull().unique(),
  dateOfBirth: date("date_of_birth"),
  /** Age in years as told at registration, for clients whose date of birth isn't known. */
  age: integer("age"),
  gender: text("gender"),
  maritalStatus: text("marital_status"),
  occupation: text("occupation"),
  education: text("education"),
  location: text("location"),
  address: text("address"),
  languages: text("languages"),
  emergencyName: text("emergency_name"),
  emergencyRelation: text("emergency_relation"),
  emergencyPhone: text("emergency_phone"),
  referralSource: text("referral_source"),
  /** Their MCH client code (ML-CL-00042) and record id, kept for reference and for re-running the copy. */
  mchCode: text("mch_code"),
  mchId: integer("mch_id").unique(),
  consentSignedAt: timestamp("consent_signed_at", { withTimezone: true }),
  /** The staff member who added this client; null for clients who booked online. */
  registeredBy: uuid("registered_by").references(() => staff.id, { onDelete: "set null" }),
  /** Set when the client is moved to the Bin: hidden everywhere, restorable for 30 days, then deleted for good. */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  /** Who moved them to the Bin (no foreign key, so removing staff never touches it). */
  deletedBy: uuid("deleted_by"),
  /** When their contact details were wiped after the Bin; sessions, payments and case history are kept. */
  anonymisedAt: timestamp("anonymised_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check("client_phone_e164", sql`${t.phoneE164} ~ '^\\+[1-9][0-9]{6,14}$'`)]);

/** One row per period a therapist was assigned to a client; `ends_at` null is the current one. */
export const clientTherapist = pgTable("client_therapist", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  assignedBy: uuid("assigned_by").references(() => staff.id, { onDelete: "set null" }),
  reason: text("reason"),
  /** Set when therapy ends (not a move to someone else): terminated, not responding or quit. */
  exitReason: text("exit_reason").$type<"terminated" | "not_responding" | "quit">(),
  exitNote: text("exit_note"),
  createdAt: createdAt(),
}, (t) => [
  // A client has at most one current therapist, even when two people reassign at the same moment.
  uniqueIndex("client_therapist_open_idx").on(t.clientId).where(sql`${t.endsAt} is null`),
  index("client_therapist_client_idx").on(t.clientId, t.startsAt),
]);

/**
 * Someone who got in touch (usually a Click-to-WhatsApp ad chat) and is being followed up by sales. Their name and
 * number live on the client row; this holds only the sales side. Closed leads stay for the conversion reports.
 */
export const lead = pgTable("lead", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  /** whatsapp_ad = clicked an ad; whatsapp = messaged without an ad; manual = added by staff. */
  source: text("source").$type<"whatsapp_ad" | "whatsapp" | "manual">().notNull(),
  /** From the ad's referral on the first message: which ad, its headline and link. */
  adId: text("ad_id"),
  adHeadline: text("ad_headline"),
  adUrl: text("ad_url"),
  assignedTo: uuid("assigned_to").references(() => staff.id, { onDelete: "set null" }),
  /** When it was last given to someone; the round robin goes by this, so leads handed out later still count. */
  assignedAt: timestamp("assigned_at", { withTimezone: true }),
  status: text("status").$type<"new" | "attempted" | "contacted" | "junk" | "lost" | "converted">().notNull().default("new"),
  /** How likely they are to book; null = not judged yet. */
  temperature: text("temperature").$type<"hot" | "warm" | "cold">(),
  followUpOn: date("follow_up_on", { mode: "string" }),
  notes: text("notes"),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  /** Why a lost lead was lost; see LOST_REASONS in leads.dto.ts. */
  lostReason: text("lost_reason"),
  /** A converted lead's deal: the booking that converted it (if any), what it was worth and a short note. */
  dealBookingId: uuid("deal_booking_id").references(() => booking.id, { onDelete: "set null" }),
  dealAmountPaise: integer("deal_amount_paise"),
  dealNote: text("deal_note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  // One open lead per person, so a second message from the same number never makes a second lead.
  uniqueIndex("lead_open_client_idx").on(t.clientId).where(sql`${t.status} not in ('converted', 'lost', 'junk')`),
  index("lead_assignee_idx").on(t.assignedTo, t.createdAt),
  check("lead_temperature", sql`${t.temperature} in ('hot', 'warm', 'cold')`),
]);

/** WhatsApp chat on the leads number, in and out, per person. The person's own words: only leads viewers can open it. */
export const whatsappMessage = pgTable("whatsapp_message", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  direction: text("direction").$type<"in" | "out">().notNull(),
  kind: text("kind").$type<"text" | "image" | "audio" | "video" | "document" | "other">().notNull().default("text"),
  /** The text, or a photo's or file's caption. */
  body: text("body"),
  /** Meta's id for a photo, voice note or file; fetched from Meta when someone opens it. */
  mediaId: text("media_id"),
  mimeType: text("mime_type"),
  /** Meta's id; null when sending failed. Also stops a repeated webhook adding the message twice. */
  waMessageId: text("wa_message_id").unique(),
  status: text("status").$type<"received" | "sent" | "delivered" | "read" | "failed">().notNull(),
  error: text("error"),
  /** Who replied. */
  staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
  /** When the person assigned opened an incoming message. */
  readAt: timestamp("read_at", { withTimezone: true }),
  at: timestamp("at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("whatsapp_message_client_idx").on(t.clientId, t.at)]);

const oneOf = (column: unknown, values: readonly string[]) => sql`${column} in (${sql.raw(values.map((v) => `'${v}'`).join(", "))})`;

/** A client's clinical record: the intake assessment. Session notes hang off it. */
export const caseHistory = pgTable("case_history", {
  intakeRevision: integer("intake_revision").notNull().default(0),
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().unique().references(() => client.id, { onDelete: "cascade" }),
  status: text("status").$type<(typeof CASE_STATUS)[number]>().notNull().default("intake_pending"),
  presentingComplaints: text("presenting_complaints"),
  onset: text("onset").$type<(typeof ONSET)[number]>(),
  duration: text("duration"),
  severity: text("severity").$type<(typeof SEVERITY)[number]>(),
  historyPresent: text("history_present"),
  pastPsychiatric: text("past_psychiatric"),
  medicalHistory: text("medical_history"),
  medication: text("medication"),
  familyHistory: text("family_history"),
  personalHistory: text("personal_history"),
  substanceUse: text("substance_use"),
  premorbidPersonality: text("premorbid_personality"),
  mseAppearance: text("mse_appearance"),
  mseCooperation: text("mse_cooperation").$type<(typeof COOPERATION)[number]>(),
  mseRapport: text("mse_rapport").$type<(typeof RAPPORT)[number]>(),
  mseSpeech: text("mse_speech"),
  mseMood: text("mse_mood"),
  mseAffect: text("mse_affect").$type<(typeof AFFECT)[number]>(),
  mseThought: text("mse_thought"),
  msePerception: text("mse_perception"),
  mseCognition: text("mse_cognition"),
  mseInsight: text("mse_insight").$type<(typeof INSIGHT)[number]>(),
  mseJudgement: text("mse_judgement").$type<(typeof JUDGEMENT)[number]>(),
  riskSuicide: text("risk_suicide").$type<(typeof RISK)[number]>(),
  riskSelfHarm: text("risk_self_harm").$type<(typeof RISK)[number]>(),
  riskOthers: text("risk_others").$type<(typeof RISK)[number]>(),
  diagnosisCode: text("diagnosis_code"),
  diagnosisLabel: text("diagnosis_label"),
  diagnosisSecondary: text("diagnosis_secondary"),
  diagnosisSpecifiers: text("diagnosis_specifiers"),
  formulation: text("formulation"),
  goalsShort: text("goals_short"),
  goalsLong: text("goals_long"),
  approach: text("approach"),
  frequency: text("frequency"),
  planNotes: text("plan_notes"),
  // The rest of the case history as MCH kept it (moved here in 2026): life history, a written mental status exam and notes.
  educationalHistory: text("educational_history"),
  occupationalHistory: text("occupational_history"),
  relationshipHistory: text("relationship_history"),
  socialHistory: text("social_history"),
  mseBehaviour: text("mse_behaviour"),
  mseEyeContact: text("mse_eye_contact"),
  mseMoodAffect: text("mse_mood_affect"),
  mseThoughtProcess: text("mse_thought_process"),
  mseThoughtContent: text("mse_thought_content"),
  mseInsightJudgement: text("mse_insight_judgement"),
  clinicalObservation: text("clinical_observation"),
  riskNotes: text("risk_notes"),
  therapistNotes: text("therapist_notes"),
  remarks: text("remarks"),
  /** The MCH record this was copied from, so the copy can be re-run without duplicates. */
  mchId: integer("mch_id").unique(),
  intakeCompletedAt: timestamp("intake_completed_at", { withTimezone: true }),
  intakeCompletedBy: uuid("intake_completed_by").references(() => staff.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => staff.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  check("case_history_status", oneOf(t.status, CASE_STATUS)),
  check("case_history_onset", oneOf(t.onset, ONSET)),
  check("case_history_severity", oneOf(t.severity, SEVERITY)),
  check("case_history_cooperation", oneOf(t.mseCooperation, COOPERATION)),
  check("case_history_rapport", oneOf(t.mseRapport, RAPPORT)),
  check("case_history_affect", oneOf(t.mseAffect, AFFECT)),
  check("case_history_insight", oneOf(t.mseInsight, INSIGHT)),
  check("case_history_judgement", oneOf(t.mseJudgement, JUDGEMENT)),
  check("case_history_risk_suicide", oneOf(t.riskSuicide, RISK)),
  check("case_history_risk_self_harm", oneOf(t.riskSelfHarm, RISK)),
  check("case_history_risk_others", oneOf(t.riskOthers, RISK)),
]);

/** Administrative approval metadata; previous clinical values are never exposed in the review queue. */
export const caseEditRequest = pgTable("case_edit_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseHistoryId: uuid("case_history_id").notNull().references(() => caseHistory.id, { onDelete: "cascade" }),
  requesterId: uuid("requester_id").notNull().references(() => staff.id),
  step: integer("step").notNull(),
  reason: text("reason").notNull(),
  revision: integer("revision").notNull(),
  status: text("status").$type<"pending" | "approved" | "rejected" | "used" | "expired">().notNull().default("pending"),
  reviewerId: uuid("reviewer_id").references(() => staff.id),
  decisionReason: text("decision_reason"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  usedAt: timestamp("used_at", { withTimezone: true }),
  previousValues: jsonb("previous_values").$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [
  check("case_edit_request_step", sql`${t.step} between 2 and 6`),
  check("case_edit_request_status", sql`${t.status} in ('pending','approved','rejected','used','expired')`),
  uniqueIndex("case_edit_request_open_idx").on(t.caseHistoryId, t.requesterId).where(sql`${t.status} in ('pending','approved')`),
  index("case_edit_request_status_idx").on(t.status, t.createdAt),
]);

export const sessionNote = pgTable("session_note", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseHistoryId: uuid("case_history_id").notNull().references(() => caseHistory.id, { onDelete: "cascade" }),
  /** The booked session this note is about; null for a session that was never booked here. */
  bookingId: uuid("booking_id").unique().references(() => booking.id, { onDelete: "set null" }),
  /** Session 1, 2, 3 … within this case. */
  number: integer("number").notNull(),
  sessionAt: timestamp("session_at", { withTimezone: true }).notNull(),
  authorId: uuid("author_id").notNull().references(() => staff.id),
  summary: text("summary").notNull(),
  risk: text("risk").$type<(typeof RISK)[number]>(),
  response: text("response").$type<(typeof RESPONSE)[number]>(),
  progress: text("progress").$type<(typeof PROGRESS)[number]>(),
  nextPlan: text("next_plan"),
  homework: text("homework"),
  followUpOn: date("follow_up_on"),
  // Also recorded in MCH's session notes.
  durationText: text("duration_text"),
  clinicalObservation: text("clinical_observation"),
  progressNotes: text("progress_notes"),
  therapistSignature: text("therapist_signature"),
  mchId: integer("mch_id").unique(),
  /** Null while a draft; once set the note can only be added to. */
  signedAt: timestamp("signed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("session_note_number_idx").on(t.caseHistoryId, t.number),
  check("session_note_risk", oneOf(t.risk, RISK)),
  check("session_note_response", oneOf(t.response, RESPONSE)),
  check("session_note_progress", oneOf(t.progress, PROGRESS)),
]);

/**
 * The therapist suggesting the client's next session: a message by WhatsApp and email with a suggested date. Nothing is
 * booked or held; the client arranges the actual time, so no slot is ever taken by a suggestion.
 */
export const followUp = pgTable("follow_up", {
  id: uuid("id").primaryKey().defaultRandom(),
  caseHistoryId: uuid("case_history_id").notNull().references(() => caseHistory.id, { onDelete: "cascade" }),
  suggestedOn: date("suggested_on").notNull(),
  partOfDay: text("part_of_day").$type<(typeof PART_OF_DAY)[number]>(),
  note: text("note"),
  sentBy: uuid("sent_by").notNull().references(() => staff.id),
  whatsapp: text("whatsapp").$type<(typeof DELIVERY)[number]>().notNull(),
  email: text("email").$type<(typeof DELIVERY)[number]>().notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("follow_up_case_idx").on(t.caseHistoryId, t.createdAt),
  check("follow_up_part_of_day", oneOf(t.partOfDay, PART_OF_DAY)),
  check("follow_up_whatsapp", oneOf(t.whatsapp, DELIVERY)),
  check("follow_up_email", oneOf(t.email, DELIVERY)),
]);

/** A correction or later remark on a signed note; the note itself is never changed. */
export const sessionNoteAddendum = pgTable("session_note_addendum", {
  id: uuid("id").primaryKey().defaultRandom(),
  noteId: uuid("note_id").notNull().references(() => sessionNote.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => staff.id),
  text: text("text").notNull(),
  createdAt: createdAt(),
}, (t) => [index("session_note_addendum_note_idx").on(t.noteId)]);

export const servicePackage = pgTable("package", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  serviceIds: uuid("service_ids").array().notNull().default(sql`'{}'::uuid[]`),
  sessions: integer("sessions").notNull(),
  validityDays: integer("validity_days"),
  priceDisplay: text("price_display"),
  /** What the client pays for the whole package, in paise. */
  pricePaise: integer("price_paise").notNull().default(0),
  /** How much service price one credit covers, in paise (₹1,000 by default): a ₹1,500 service takes 1.5 credits. */
  creditValuePaise: integer("credit_value_paise").notNull().default(100000),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
}, (t) => [check("package_sessions_positive", sql`${t.sessions} > 0`)]);

export const clientPackage = pgTable("client_package", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  packageId: uuid("package_id").notNull().references(() => servicePackage.id),
  /** Credits and price as sold, so later edits to the package never change what this client bought. */
  pricePaise: integer("price_paise").notNull().default(0),
  /** Credits in thousandths (1,500 = 1.5 credits), so a part-used credit stays exact. */
  creditsTotalMilli: integer("credits_total_milli").notNull().default(0),
  creditsLeftMilli: integer("credits_left_milli").notNull().default(0),
  creditValuePaise: integer("credit_value_paise").notNull().default(100000),
  /** Money still unspent from what the client paid. It falls separately from credits: a dearer tier takes its full price. */
  valueLeftPaise: integer("value_left_paise").notNull().default(0),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  paymentNote: text("payment_note"),
  createdAt: createdAt(),
}, (t) => [
  index("client_package_client_idx").on(t.clientId),
  check("client_package_credits_within_total", sql`${t.creditsLeftMilli} >= 0 and ${t.creditsLeftMilli} <= ${t.creditsTotalMilli}`),
  check("client_package_credit_value_positive", sql`${t.creditValuePaise} > 0`),
  check("client_package_value_within_price", sql`${t.valueLeftPaise} >= 0 and ${t.valueLeftPaise} <= ${t.pricePaise}`),
]);

/** Money a client has paid in advance. Each top-up is its own lot so it can expire on its own date (one year). */
export const walletLot = pgTable("wallet_lot", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  amountPaise: integer("amount_paise").notNull(),
  remainingPaise: integer("remaining_paise").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  note: text("note"),
  createdAt: createdAt(),
}, (t) => [
  index("wallet_lot_client_idx").on(t.clientId, t.expiresAt),
  check("wallet_lot_amount_positive", sql`${t.amountPaise} > 0`),
  check("wallet_lot_remaining_within_amount", sql`${t.remainingPaise} >= 0 and ${t.remainingPaise} <= ${t.amountPaise}`),
]);

/**
 * Overlap protection: migration 0001 adds a Postgres exclusion constraint so one staff
 * member can never hold two non-cancelled bookings whose times overlap.
 */
export const booking = pgTable("booking", {
  id: uuid("id").primaryKey().defaultRandom(),
  number: bigint("number", { mode: "number" }).generatedAlwaysAsIdentity().notNull().unique(),
  serviceId: uuid("service_id").notNull().references(() => service.id),
  staffId: uuid("staff_id").notNull().references(() => staff.id),
  clientId: uuid("client_id").notNull().references(() => client.id),
  clientPackageId: uuid("client_package_id").references(() => clientPackage.id),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  status: bookingStatus("status").notNull().default("upcoming"),
  /** Set by staff for now; a payment provider can update it later. */
  paymentStatus: paymentStatus("payment_status").notNull().default("pending"),
  /** Online payment: when the current attempt runs out (10 minutes), and the last moment the client may still resume (24 hours). */
  paymentDueAt: timestamp("payment_due_at", { withTimezone: true }),
  resumeUntil: timestamp("resume_until", { withTimezone: true }),
  /** The time was given back because payment wasn't completed; the booking no longer blocks the calendar. */
  slotReleased: boolean("slot_released").notNull().default(false),
  amountPaise: integer("amount_paise"),
  /** What the session cost when it was booked (that therapist's price), whatever later paid for it. Null when the price is text or unknown. */
  pricePaise: integer("price_paise"),
  /** Paid with this many package credits (thousandths) and/or this much wallet money; both zero once returned. */
  creditMilli: integer("credit_milli").notNull().default(0),
  /** The video link clients join: made by Google, or pasted by staff. */
  meetingUrl: text("meeting_url"),
  meetingSource: text("meeting_source"),
  /** Staff override for this booking only: "on" gives it a Meet link even if the service is in person, "off" takes it away. Null follows the service. */
  meetingOverride: text("meeting_override"),
  creditPaise: integer("credit_paise").notNull().default(0),
  /** Who missed a no-show appointment. Empty for older no-shows and for every other status. */
  noShowBy: noShowBy("no_show_by"),
  /** Set from Pending case notes when no note will come: "psychologist_left" or "not_paid". Not a status change. */
  noteWaived: text("note_waived").$type<"psychologist_left" | "not_paid">(),
  /** A desk booking whose QR sells a package: the amount is the package price; once paid the package is the client's and
   * its first credit pays this session (packageSoldAt). */
  packageToSellId: uuid("package_to_sell_id"),
  packageSoldAt: timestamp("package_sold_at", { withTimezone: true }),
  source: bookingSource("source").notNull(),
  isFollowUp: boolean("is_follow_up").notNull().default(false),
  followUpSource: text("follow_up_source").$type<"existing_client" | "staff" | null>(),
  manageTokenHash: text("manage_token_hash"),
  /** From the Idempotency-Key header, so a retried create never books twice. */
  idempotencyKey: text("idempotency_key").unique(),
  cancellationReason: text("cancellation_reason"),
  cancelledBy: text("cancelled_by"),
  rescheduledFromId: uuid("rescheduled_from_id"),
  formAnswers: jsonb("form_answers").$type<Record<string, string>>().notNull().default({}),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("booking_staff_status_starts_idx").on(t.staffId, t.status, t.startsAt),
  index("booking_client_idx").on(t.clientId),
  index("booking_starts_idx").on(t.startsAt),
  index("booking_status_starts_idx").on(t.status, t.startsAt),
  check("booking_start_before_end", sql`${t.startsAt} < ${t.endsAt}`),
  check("booking_no_show_by_needs_no_show", sql`${t.noShowBy} is null or ${t.status} = 'no_show'`),
]);

/**
 * Short-lived hold on a slot while a client fills in the booking form on the website, so two people
 * can't both get to the last step for the same time. Expired holds are ignored and cleaned up.
 */
export const slotHold = pgTable("slot_hold", {
  id: uuid("id").primaryKey().defaultRandom(),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").notNull().references(() => service.id, { onDelete: "cascade" }),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  /** Hash of the hold token returned to the website; the booking request presents the token. */
  tokenHash: text("token_hash").notNull().unique(),
  releaseAt: timestamp("release_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("slot_hold_staff_release_idx").on(t.staffId, t.releaseAt),
  check("slot_hold_start_before_end", sql`${t.startsAt} < ${t.endsAt}`),
]);

/** The event we wrote to a staff member's calendar for a booking, so reschedule and cancel update the right one. */
export const bookingCalendarEvent = pgTable("booking_calendar_event", {
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  provider: text("provider").notNull(),
  externalEventId: text("external_event_id").notNull(),
  /** Whose calendar holds the event; null means the booking's own staff member. */
  calendarStaffId: uuid("calendar_staff_id").references(() => staff.id, { onDelete: "cascade" }),
  createdAt: createdAt(),
}, (t) => [primaryKey({ columns: [t.bookingId, t.provider] })]);

/**
 * A package or wallet top-up the website sold and told us about, with Razorpay's own details. The unique payment id
 * makes a repeated report (a retry, a double click) credit the client only once.
 */
export const creditPurchase = pgTable("credit_purchase", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id),
  kind: text("kind").notNull(),
  clientPackageId: uuid("client_package_id").references(() => clientPackage.id),
  walletLotId: uuid("wallet_lot_id").references(() => walletLot.id),
  amountPaise: integer("amount_paise").notNull(),
  currency: text("currency").notNull().default("INR"),
  razorpayOrderId: text("razorpay_order_id"),
  razorpayPaymentId: text("razorpay_payment_id").notNull().unique(),
  method: text("method"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [
  index("credit_purchase_client_idx").on(t.clientId),
  check(
    "credit_purchase_one_target",
    sql`(${t.kind} = 'package' and ${t.clientPackageId} is not null and ${t.walletLotId} is null)
      or (${t.kind} = 'wallet' and ${t.walletLotId} is not null and ${t.clientPackageId} is null)`,
  ),
]);

/**
 * What a booking was paid with: one package session, or some wallet money from one lot. Kept after a cancel
 * (with `returned_at` set) so a balance can always be explained.
 */
export const creditUse = pgTable("credit_use", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  clientPackageId: uuid("client_package_id").references(() => clientPackage.id),
  walletLotId: uuid("wallet_lot_id").references(() => walletLot.id),
  creditsMilli: integer("credits_milli").notNull().default(0),
  /** How much of the booking's price this use paid. */
  coveredPaise: integer("covered_paise").notNull().default(0),
  amountPaise: integer("amount_paise").notNull().default(0),
  /** What this use was worth in rupees: the money taken, or the package price divided by its sessions. */
  valuePaise: integer("value_paise").notNull().default(0),
  returnedAt: timestamp("returned_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("credit_use_booking_idx").on(t.bookingId),
  check(
    "credit_use_one_source",
    sql`(${t.clientPackageId} is not null and ${t.walletLotId} is null and ${t.creditsMilli} > 0 and ${t.amountPaise} = 0)
      or (${t.walletLotId} is not null and ${t.clientPackageId} is null and ${t.creditsMilli} = 0 and ${t.amountPaise} > 0)`,
  ),
]);

/**
 * Calendar writes waiting to happen. One row per booking, so a quick reschedule-then-cancel collapses to the last
 * thing that matters, and a Google outage delays the write without ever touching the booking itself.
 */
export const calendarJob = pgTable("calendar_job", {
  bookingId: uuid("booking_id").primaryKey().references(() => booking.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  lastError: text("last_error"),
  createdAt: createdAt(),
}, (t) => [index("calendar_job_due_idx").on(t.runAt), check("calendar_job_action", sql`${t.action} in ('upsert', 'delete', 'refresh')`)]);

export const notification = pgTable("notification", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  channel: notificationChannel("channel").notNull(),
  template: text("template").notNull(),
  status: notificationStatus("status").notNull().default("queued"),
  providerMessageId: text("provider_message_id"),
  error: text("error"),
  /** When to send. Reminders are stored ahead of time and re-planned when a booking moves or is cancelled. */
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  /** e.g. "<bookingId>:reminder_24h:whatsapp". A second enqueue of the same message is a no-op. */
  dedupeKey: text("dedupe_key").unique(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("notification_booking_idx").on(t.bookingId),
  index("notification_due_idx").on(t.status, t.scheduledFor),
]);

/** "When X happens to a booking, send Y". Empty `serviceIds` means every service. */
export const workflow = pgTable("workflow", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  active: boolean("active").notNull().default(true),
  trigger: workflowTrigger("trigger").notNull(),
  timing: workflowTiming("timing").notNull().default("immediately"),
  offsetMin: integer("offset_min").notNull().default(0),
  channel: workflowChannel("channel").notNull(),
  /** Channel settings (subject and body, WhatsApp template, or webhook URL), validated by Zod in the service. */
  config: jsonb("config").notNull().$type<Record<string, unknown>>(),
  serviceIds: uuid("service_ids").array().notNull().default(sql`'{}'::uuid[]`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("workflow_name_idx").on(sql`lower(${t.name})`),
  check("workflow_offset_non_negative", sql`${t.offsetMin} >= 0`),
  check("workflow_immediate_has_no_offset", sql`${t.timing} <> 'immediately' or ${t.offsetMin} = 0`),
]);

/** One message a workflow owes a booking. Doubles as the log: the rendered message is kept here. */
export const workflowRun = pgTable("workflow_run", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowId: uuid("workflow_id").notNull().references(() => workflow.id, { onDelete: "cascade" }),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  status: workflowRunStatus("status").notNull().default("queued"),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull().defaultNow(),
  attempts: integer("attempts").notNull().default(0),
  recipient: text("recipient"),
  message: text("message"),
  error: text("error"),
  providerMessageId: text("provider_message_id"),
  /** "<workflowId>:<bookingId>": a second enqueue for the same booking is a no-op. */
  dedupeKey: text("dedupe_key").notNull().unique(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("workflow_run_due_idx").on(t.status, t.scheduledFor),
  index("workflow_run_booking_idx").on(t.bookingId),
  index("workflow_run_workflow_idx").on(t.workflowId, t.createdAt),
]);

/**
 * A payment reported against a booking: by the firm's website (which runs Razorpay Checkout) or typed in by
 * staff. This app never talks to Razorpay; it keeps the details so staff can find the payment there.
 */
export const payment = pgTable("payment", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookingId: uuid("booking_id").notNull().references(() => booking.id, { onDelete: "cascade" }),
  status: text("status").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  currency: text("currency").notNull().default("INR"),
  razorpayOrderId: text("razorpay_order_id"),
  /** Unique, so the website reporting the same payment twice (a retry) is recognised and not counted twice. */
  razorpayPaymentId: text("razorpay_payment_id").unique(),
  method: text("method"),
  /** When the provider says it happened; falls back to when we were told. */
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
  errorCode: text("error_code"),
  errorDescription: text("error_description"),
  source: text("source").notNull().default("website"),
  recordedByStaffId: uuid("recorded_by_staff_id").references(() => staff.id, { onDelete: "set null" }),
  notes: text("notes"),
  /** Money was taken for a booking that had already been cancelled; refund it in Razorpay. */
  needsRefund: boolean("needs_refund").notNull().default(false),
  createdAt: createdAt(),
}, (t) => [
  index("payment_booking_idx").on(t.bookingId),
  check("payment_status", sql`${t.status} in ('paid', 'failed', 'refunded')`),
  check("payment_amount_non_negative", sql`${t.amountPaise} >= 0`),
]);

/** Credentials for the firm's website and other tools. Only a SHA-256 hash of the key is stored. */
export const apiKey = pgTable("api_key", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  keyPrefix: text("key_prefix").notNull(),
  keyHash: text("key_hash").notNull().unique(),
  scopes: text("scopes").array().notNull().default(sql`'{}'::text[]`),
  lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const auditLog = pgTable("audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorStaffId: uuid("actor_staff_id").references(() => staff.id, { onDelete: "set null" }),
  actorApiKeyId: uuid("actor_api_key_id").references(() => apiKey.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  entity: text("entity").notNull(),
  entityId: text("entity_id"),
  details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("audit_log_entity_idx").on(t.entity, t.entityId)]);

/**
 * One row per one-time code sent to a client's WhatsApp. The code itself is never stored, only an HMAC of it.
 * "Timed out" is not a stored status: a row still `created` whose `expires_at` has passed is timed out, so nothing
 * has to sweep the table.
 */
export const otpRequest = pgTable("otp_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  // The short running number admins quote ("Request 188").
  requestNo: integer("request_no").notNull().generatedAlwaysAsIdentity().unique(),
  reference: text("reference").notNull().unique(),
  phoneE164: text("phone_e164").notNull(),
  countryCode: text("country_code"),
  codeHash: text("code_hash").notNull(),
  status: text("status").notNull().default("created"),
  attempts: integer("attempts").notNull().default(0),
  maxAttempts: integer("max_attempts").notNull().default(5),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  providerMessageId: text("provider_message_id"),
  failureReason: text("failure_reason"),
  apiKeyId: uuid("api_key_id").references(() => apiKey.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  check("otp_request_status", sql`${t.status} in ('created','verified','not_verified','replaced','send_failed')`),
  index("otp_request_phone_idx").on(t.phoneE164, t.createdAt),
  index("otp_request_created_idx").on(t.createdAt),
]);

/**
 * A psychologist asking the consultation coordinators (CCD) to arrange a client's next session. The two talk it through in
 * the request's messages. Scheduling only: clinical notes stay in the case history, which CCD can't open.
 */
export const followUpRequest = pgTable("follow_up_request", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientId: uuid("client_id").notNull().references(() => client.id, { onDelete: "cascade" }),
  psychologistId: uuid("psychologist_id").notNull().references(() => staff.id),
  createdBy: uuid("created_by").notNull().references(() => staff.id),
  /** Roughly when, as the psychologist suggests it; the CCD agrees the real time with the client. */
  suggestedOn: date("suggested_on", { mode: "string" }),
  partOfDay: text("part_of_day").$type<"morning" | "afternoon" | "evening">(),
  status: text("status").$type<"new" | "contacting" | "waiting_psychologist" | "booked" | "declined">().notNull().default("new"),
  bookingId: uuid("booking_id").references(() => booking.id, { onDelete: "set null" }),
  lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  // One open request per client, so the CCD never arranges the same session twice.
  uniqueIndex("follow_up_request_open_idx").on(t.clientId).where(sql`${t.status} not in ('booked', 'declined')`),
  index("follow_up_request_psychologist_idx").on(t.psychologistId, t.lastMessageAt),
  index("follow_up_request_status_idx").on(t.status, t.lastMessageAt),
]);

export const followUpMessage = pgTable("follow_up_message", {
  id: uuid("id").primaryKey().defaultRandom(),
  requestId: uuid("request_id").notNull().references(() => followUpRequest.id, { onDelete: "cascade" }),
  authorId: uuid("author_id").notNull().references(() => staff.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
}, (t) => [index("follow_up_message_request_idx").on(t.requestId, t.createdAt)]);

/** When each person last opened a request, for the unread badge. */
export const followUpRead = pgTable("follow_up_read", {
  requestId: uuid("request_id").notNull().references(() => followUpRequest.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id").notNull().references(() => staff.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at", { withTimezone: true }).notNull(),
}, (t) => [primaryKey({ columns: [t.requestId, t.staffId] })]);

/** An admin's change to a role's default permissions (features/access/permissions.ts); a role without a row uses the default. */
export const rolePermission = pgTable("role_permission", {
  accessRole: text("access_role").notNull(),
  permission: text("permission").notNull(),
  allowed: boolean("allowed").notNull(),
  updatedAt: updatedAt(),
}, (t) => [primaryKey({ columns: [t.accessRole, t.permission] })]);
