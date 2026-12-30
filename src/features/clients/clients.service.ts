import type { Actor } from "@/features/audit/audit.types";
import { DomainError } from "@/features/shared/errors";
import { isUuid } from "@/features/shared/validation";
import { clientReference, EXIT_REASONS, mchCodeNumber, type ClientDirectoryFilters, type ClientDTO, type ExitReason } from "./clients.dto";
import type { ClientsRepository } from "./clients.repository";
import { assignTherapistInput, clientCreateInput, clientPhoneInput, clientProfileInput, clientUpdateInput } from "./clients.schemas";

/** How long a deleted client can be restored before they are deleted for good. */
export const BIN_DAYS = 30;

export function createClientsService({ clientsRepo }: { clientsRepo: ClientsRepository }) {
  async function get(id: string): Promise<ClientDTO> {
    const row = isUuid(id) ? await clientsRepo.findById(id) : null;
    if (!row) throw new DomainError("not_found", `Client ${id} not found`);
    return row;
  }

  /** A registration time from the form becomes the time the client counts as registered; none keeps it. */
  function withRegistration<T extends { registeredAt: Date | null }>({ registeredAt, ...rest }: T) {
    return registeredAt ? { ...rest, createdAt: registeredAt } : rest;
  }

  async function save(actor: Actor, id: string, data: Record<string, unknown>) {
    await get(id);
    // Contact details are personal data: record which fields changed, not their values.
    const row = await clientsRepo.update(id, data, {
      actor,
      action: "update",
      entity: "client",
      entityId: id,
      details: { fields: Object.keys(data) },
    });
    if (!row) throw new DomainError("not_found", `Client ${id} not found`);
    return row;
  }

  return {
    get,
    findByPhone: (phoneE164: string) => clientsRepo.findByPhone(phoneE164),
    list: (opts?: { q?: string; limit?: number; relevance?: boolean; from?: Date; to?: Date }) => clientsRepo.list(opts),
    therapistHistory: (clientId: string) => clientsRepo.therapistHistory(clientId),

    /** The clients directory. A therapist filter that isn't a staff id (or "unassigned") is ignored. */
    directory: (f: ClientDirectoryFilters = {}) =>
      clientsRepo.directory({
        ...f,
        q: f.q?.trim() || undefined,
        therapist: f.therapist === "unassigned" || (f.therapist && isUuid(f.therapist)) ? f.therapist : undefined,
      }),

    /** Whether a staff member treats or has treated this client; what a psychologist needs to open the client. */
    hasTreated: (clientId: string, staffId: string) => (isUuid(clientId) ? clientsRepo.hasTreated(clientId, staffId) : Promise.resolve(false)),

    /** Adds a client by hand. Clients are matched by mobile number, so a number already on file is refused. */
    async create(actor: Actor, input: unknown): Promise<ClientDTO> {
      const data = clientCreateInput.parse(input);
      const existing = await clientsRepo.findByPhone(data.phone);
      if (existing) throw new DomainError("conflict", `A client with mobile ${data.phone} already exists: ${existing.name} (${clientReference(existing.number)})`);
      const { phone, ...rest } = withRegistration(data);
      // Personal data: the audit row says a client was added, not who.
      return clientsRepo.create({ ...rest, email: rest.email ?? null, phoneE164: phone, registeredBy: actor.staffId ?? null },{ actor, action: "create", entity: "client" });
    },

    // Async, so bad input comes back as a rejected promise like every other failure.
    update: async (actor: Actor, id: string, input: unknown) => save(actor, id, clientUpdateInput.parse(input)),

    /** The full edit form: contact details plus every profile field. */
    updateProfile: async (actor: Actor, id: string, input: unknown) => save(actor, id, withRegistration(clientProfileInput.parse(input))),

    therapistCounts: () => clientsRepo.therapistCounts(),

    /**
     * Corrects the client's mobile number. It is how they sign in on the website and where messages go, and it identifies
     * one person, so a number already on another record is refused.
     */
    async changePhone(actor: Actor, id: string, input: unknown): Promise<ClientDTO> {
      const { phone } = clientPhoneInput.parse(input);
      const c = await get(id);
      if (c.phoneE164 === phone) throw new DomainError("invalid", "That is already this client's number");
      const other = await clientsRepo.findByPhone(phone);
      if (other) {
        const where = (await clientsRepo.findBinned(other.id)) ? "in the Bin" : "already saved";
        throw new DomainError("conflict", `That number belongs to another record ${where}: ${other.name} (${clientReference(other.number)}). If it is the same person, ask an admin to merge the two records`);
      }
      // Personal data: the audit row says the number changed, not what it was or is.
      const row = await clientsRepo.changePhone(id, phone, { actor, action: "change_phone", entity: "client", entityId: id, details: { fields: ["phoneE164"] } });
      if (!row) throw new DomainError("not_found", `Client ${id} not found`);
      return row;
    },

    /**
     * Moves a client to the Bin: gone from every list at once, restorable for BIN_DAYS, then deleted for good with their
     * bookings, payments and case history. Sessions still to come must be cancelled first, so their calendar events
     * and the client's messages are dealt with the usual way.
     */
    async remove(actor: Actor, id: string, now = new Date()) {
      const c = await get(id);
      const { upcoming } = await clientsRepo.deletionCounts(id, now);
      if (upcoming) {
        throw new DomainError("conflict", `${clientReference(c.number)} has ${upcoming} upcoming session${upcoming === 1 ? "" : "s"}. Cancel ${upcoming === 1 ? "it" : "them"} first, then delete the client`);
      }
      // Personal data: the audit row keeps the client number, not the name.
      await clientsRepo.bin(id, actor.staffId ?? null, now, { actor, action: "bin", entity: "client", entityId: id, details: { number: c.number } });
      return c;
    },

    /** Therapy has ended with the current psychologist: terminated, client not responding, or client quit. */
    async endTherapy(actor: Actor, clientId: string, input: { reason: string; note?: string | null }, now = new Date()) {
      const c = await get(clientId);
      if (!(EXIT_REASONS as readonly string[]).includes(input.reason)) throw new DomainError("invalid", "Choose why therapy ended");
      const note = input.note?.trim().slice(0, 500) || null;
      const ended = await clientsRepo.endTherapy(clientId, { reason: input.reason as ExitReason, note, at: now }, {
        actor, action: "end_therapy", entity: "client", entityId: clientId, details: { number: c.number, reason: input.reason },
      });
      if (!ended) throw new DomainError("conflict", "This client has no current psychologist");
      return c;
    },

    /** Two records of the same person (booked with two numbers): keep `intoRef` (a client ID like ML-CL-00355). */
    async merge(actor: Actor, fromId: string, intoRef: string, now = new Date()) {
      const from = await get(fromId);
      const n = mchCodeNumber(intoRef.toUpperCase());
      const into = n === null ? null : await clientsRepo.findByNumber(n);
      if (!into) throw new DomainError("not_found", `No client ${intoRef.trim() || "with that ID"}. Use the ID of the record to keep, like ML-CL-00355`);
      if (into.id === from.id) throw new DomainError("invalid", "Choose the other record, not this one");
      const result = await clientsRepo.merge(from.id, into.id, actor.staffId ?? null, now, {
        actor, action: "merge", entity: "client", entityId: from.id, details: { from: from.number, into: into.number },
      });
      if (result === "two_case_histories") {
        throw new DomainError("conflict", "Both records have a written intake. Ask the psychologist which one to keep and clear the other intake, then merge");
      }
      return into;
    },

    bin: () => clientsRepo.binned(),

    async restore(actor: Actor, id: string) {
      const c = isUuid(id) ? await clientsRepo.findBinned(id) : null;
      if (!c) throw new DomainError("not_found", "That client is not in the Bin");
      await clientsRepo.restore(id, { actor, action: "restore", entity: "client", entityId: id, details: { number: c.number } });
      return c;
    },

    /** "Delete for good" from the Bin: wipes their contact details; sessions, payments and case history are kept. */
    async purge(actor: Actor, id: string, now = new Date()) {
      const c = isUuid(id) ? await clientsRepo.findBinned(id) : null;
      if (!c) throw new DomainError("not_found", "That client is not in the Bin");
      const { bookings, payments } = await clientsRepo.deletionCounts(id, now);
      await clientsRepo.anonymise(id, now, { actor, action: "anonymise", entity: "client", entityId: id, details: { number: c.number, bookings, payments } });
    },

    /** Run by the background worker: wipes the contact details of Bin entries older than BIN_DAYS (records are kept). */
    async emptyBin(now = new Date()) {
      const due = await clientsRepo.binnedBefore(new Date(now.getTime() - BIN_DAYS * 86_400_000));
      for (const c of due) {
        const { bookings, payments } = await clientsRepo.deletionCounts(c.id, now);
        await clientsRepo.anonymise(c.id, now, { actor: {}, action: "anonymise", entity: "client", entityId: c.id, details: { number: c.number, bookings, payments, after: `${BIN_DAYS} days in the Bin` } });
      }
      return due.length;
    },

    async assignTherapist(actor: Actor, clientId: string, input: unknown, now = new Date()) {
      const { staffId, reason } = assignTherapistInput.parse(input);
      await get(clientId);
      const active = await clientsRepo.staffIsActive(staffId);
      if (active === null) throw new DomainError("not_found", `Staff member ${staffId} not found`);
      if (!active) throw new DomainError("invalid", `Staff member ${staffId} is past staff`);
      const current = await clientsRepo.currentTherapistId(clientId);
      if (current === staffId) throw new DomainError("conflict", `Staff member ${staffId} is already this client's therapist`);
      // Someone reading the history later needs to know why the client moved.
      if (current && !reason) throw new DomainError("invalid", `Give a reason for moving client ${clientId} to another therapist`);
      await clientsRepo.assignTherapist(clientId, { staffId, assignedBy: actor.staffId ?? null, reason, at: now }, {
        actor,
        action: "assign_therapist",
        entity: "client",
        entityId: clientId,
        details: { staffId, previousStaffId: current },
      });
    },
  };
}

export type ClientsService = ReturnType<typeof createClientsService>;
