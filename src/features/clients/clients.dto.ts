import type { Designation } from "@/features/staff/staff.dto";

export type ClientDTO = {
  id: string;
  /** The running number staff quote as the client ID; see clientReference. For MCH clients it is their MCH number. */
  number: number;
  name: string;
  phoneE164: string;
  /** Set only for MCH clients copied with a shared or unreadable number: show this instead of phoneE164. */
  phoneAsEntered: string | null;
  email: string | null;
  whatsappOptIn: boolean;
  notes: string | null;
  /** YYYY-MM-DD. */
  dateOfBirth: string | null;
  /** Age as told at registration; used only when there is no date of birth. */
  age: number | null;
  gender: string | null;
  maritalStatus: string | null;
  occupation: string | null;
  education: string | null;
  location: string | null;
  address: string | null;
  languages: string | null;
  emergencyName: string | null;
  emergencyRelation: string | null;
  emergencyPhone: string | null;
  referralSource: string | null;
  /** Their old MCH client code (ML-CL-00042), for clients copied from MCH. */
  mchCode: string | null;
  consentSignedAt: Date | null;
  registeredBy: string | null;
  createdAt: Date;
};

/** Choices on the client forms; a value saved before these existed is still shown. */
export const GENDERS = ["Female", "Male", "Non-binary", "Other", "Prefer not to say"];
export const MARITAL_STATUSES = ["Single", "Married", "Divorced", "Widowed", "Separated", "Other"];

/** True for the placeholder key given to an MCH client whose number couldn't be used (see client.phoneAsEntered). */
export const isPlaceholderPhone = (e164: string) => e164.startsWith("+9100");

/** ML-CL-00142: MCH's client ID series, which clients copied from MCH keep and new clients continue. */
export function clientReference(number: number): string {
  return `ML-CL-${String(number).padStart(5, "0")}`;
}

/** The number in an MCH client code (ML-CL-00042 → 42), or null when the code isn't in that form. */
export function mchCodeNumber(code: string): number | null {
  const m = /^ML-CL-(\d+)$/.exec(code.trim());
  return m ? Number(m[1]) : null;
}

/** Whole years from a YYYY-MM-DD birth date to `today` (YYYY-MM-DD), or the age recorded at registration. */
export function clientAge(c: Pick<ClientDTO, "dateOfBirth" | "age">, today: string): number | null {
  if (!c.dateOfBirth) return c.age;
  const [by, bm, bd] = c.dateOfBirth.split("-").map(Number);
  const [ty, tm, td] = today.split("-").map(Number);
  return ty - by - (tm < bm || (tm === bm && td < bd) ? 1 : 0);
}

/** A row of the clients directory: the client plus who treats them and how far their case history is. */
export type ClientDirectoryRow = ClientDTO & {
  bookings: number;
  /** Real sessions already held (not cancelled, not missed) and still to come; unpaid online attempts never count. */
  sessionsDone: number;
  sessionsUpcoming: number;
  therapistId: string | null;
  therapistName: string | null;
  therapistActive: boolean | null;
  assignedByName: string | null;
  registeredByName: string | null;
  /** Null until a case history is started. */
  caseStatus: "intake_pending" | "in_treatment" | "concluded" | null;
};

export type ClientDirectoryFilters = {
  q?: string;
  /** False when the viewer cannot see contact details: search names and client IDs only. */
  searchContact?: boolean;
  /** A staff id, or "unassigned". */
  therapist?: string;
  /** Only clients this staff member treats now or has treated. */
  treatedBy?: string;
  from?: Date;
  to?: Date;
};

/** A psychologist's current clients, for the per-psychologist tabs. */
export type ClientTherapistCount = { staffId: string | null; name: string | null; active: boolean; clients: number };

/** One period a therapist was assigned to a client, newest first in lists. */
export type TherapistPeriodDTO = {
  id: string;
  staffId: string;
  staffName: string;
  designation: Designation | null;
  /** False once the therapist has left the firm. */
  staffActive: boolean;
  startsAt: Date;
  endsAt: Date | null;
  assignedByName: string | null;
  reason: string | null;
  /** Why therapy ended with this therapist (not a move), and a note. */
  exitReason: "terminated" | "not_responding" | "quit" | null;
  exitNote: string | null;
  /** Completed sessions with this therapist during the period. */
  sessions: number;
};

/** Contact details a booking request carries; matched to an existing client by phone. */
export type ClientContact = { name: string; phoneE164: string; email: string | null; whatsappOptIn: boolean };

/** Why therapy ended with a psychologist. */
export const EXIT_REASONS = ["terminated", "not_responding", "quit"] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];
export const EXIT_REASON_LABEL: Record<ExitReason, string> = {
  terminated: "Terminated",
  not_responding: "Client not responding",
  quit: "Client quit",
};
