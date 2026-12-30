import Link from "next/link";
import { app } from "@/features/container";
import { clientAge, clientReference } from "@/features/clients/clients.dto";
import { dayRange } from "@/lib/day-range";
import { dateLabel, isoDay, phoneLabel } from "@/lib/format";
import { allowed, requirePermission } from "@/lib/session";
import { StatusBadge } from "@/components/CaseBadges";
import { Notice } from "@/components/Notice";
import { PageHeader } from "@/components/Shell";

export const dynamic = "force-dynamic";
export const metadata = { title: "Clients" };

const LIMIT = 500;

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; therapist?: string; from?: string; to?: string; error?: string }> }) {
  const me = await requirePermission("clients.view", "clients.own");
  const sp = await searchParams;
  // Psychologists see only the clients they treat or have treated, read-only and without contact details.
  const everyone = allowed(me, "clients.view");
  const contact = allowed(me, "clients.contact");
  const caseStatus = me.clinicalAdmin || (["casenotes.write", "casenotes.read_all", "casenotes.pending"] as const).some((p) => allowed(me, p));
  const tz = (await app().settings.get()).timezone;
  const range = dayRange(sp.from, sp.to, tz);
  const [rows, team, therapistRoles, counts] = await Promise.all([
    app().clients.directory({ q: sp.q, searchContact: contact, therapist: everyone ? sp.therapist : undefined, treatedBy: everyone ? undefined : me.id, ...range }),
    everyone ? app().staff.list() : Promise.resolve([]),
    app().access.rolesWith("casenotes.write"),
    everyone ? app().clients.therapistCounts() : Promise.resolve([]),
  ]);
  // A tab per psychologist: everyone working now, and past ones who still have clients.
  const clientsOf = new Map(counts.map((r) => [r.staffId ?? "unassigned", r.clients]));
  const tabs = [
    { key: "", label: "All clients", n: counts.reduce((t, r) => t + r.clients, 0) },
    ...team.filter((m) => (m.active && therapistRoles.includes(m.accessRole)) || clientsOf.has(m.id))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
      .map((m) => ({ key: m.id, label: m.active ? m.name : `${m.name} (past)`, n: clientsOf.get(m.id) ?? 0 })),
    { key: "unassigned", label: "Unassigned", n: clientsOf.get("unassigned") ?? 0 },
  ];
  const filters = [range.from || range.to].filter(Boolean).length;
  const today = isoDay(new Date(), tz);
  const href = (patch: Record<string, string>) => `?${new URLSearchParams(Object.entries({ ...sp, error: "", ...patch }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <PageHeader
        title={everyone ? "Clients" : "My clients"}
        subtitle={everyone
          ? "Registered clients and their psychologists. Unpaid online booking attempts are kept in Bookings."
          : "The clients you treat or have treated. Contact details are kept with the front desk."}
        action={everyone && <div className="flex gap-2">
          {allowed(me, "clients.delete") && <Link href="/admin/clients/bin" className="btn-ghost">Bin</Link>}
          <Link href="/admin/clients/new" className="btn">Register new client</Link>
        </div>}
      />
      <Notice error={sp.error} />
      {everyone && (
        <nav className="tabs max-w-full flex-wrap" aria-label="Clients by psychologist">
          {tabs.map((t) => (
            <Link key={t.key} href={href({ therapist: t.key })} className={`tab ${(sp.therapist ?? "") === t.key ? "tab-active" : ""}`} aria-current={(sp.therapist ?? "") === t.key ? "page" : undefined}>
              {t.label} <span className="tabular-nums text-zinc-500">{t.n}</span>
            </Link>
          ))}
        </nav>
      )}
      <div className="mb-6 flex flex-wrap items-start gap-2">
        <form className="flex max-w-md flex-1 gap-2" action="/admin/clients">
          {Object.entries({ therapist: sp.therapist, from: sp.from, to: sp.to }).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
          <input className="input" name="q" defaultValue={sp.q} placeholder={contact ? "Search name, client ID, phone or email" : "Search name or client ID"} aria-label="Search clients" />
          <button className="btn-ghost" type="submit">Search</button>
        </form>
        {everyone && (
          // Used less often than search, so folded away; it stays open while a filter is on.
          <details open={filters > 0}>
            <summary className="btn-ghost cursor-pointer list-none select-none">
              Filters{filters > 0 && <span className="rounded-full bg-black px-1.5 text-[11px] font-medium text-white">{filters}</span>}
            </summary>
            <form action="/admin/clients" className="card mt-2 flex flex-wrap items-end gap-3 p-4">
              {sp.q && <input type="hidden" name="q" value={sp.q} />}
              {sp.therapist && <input type="hidden" name="therapist" value={sp.therapist} />}
              <fieldset className="flex flex-wrap items-end gap-2">
                <legend className="label">Registered between</legend>
                <input className="input w-auto" name="from" type="date" defaultValue={sp.from ?? ""} aria-label="From" />
                <span className="pb-2 text-sm text-zinc-500">to</span>
                <input className="input w-auto" name="to" type="date" defaultValue={sp.to ?? ""} aria-label="To" />
              </fieldset>
              <button className="btn" type="submit">Apply</button>
              {filters > 0 && <Link className="btn-ghost" href={href({ from: "", to: "" })}>Clear</Link>}
            </form>
          </details>
        )}
      </div>
      <div className="card overflow-x-auto">
        <table className="table table-stack min-w-[64rem]">
          <thead>
            <tr>
              <th>Client ID</th>
              <th>Name</th>
              <th>Occupation · location</th>
              <th>Education · marital status</th>
              <th>Registered</th>
              {contact && <th>Phone · email</th>}
              <th>Psychologist</th>
              {caseStatus && <th>Case history</th>}
              <th className="text-right">Sessions</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={9} className="py-10 text-center text-zinc-600">No clients{sp.q || filters || sp.therapist ? " match these filters" : everyone ? " yet" : " assigned to you yet"}.</td></tr>
            )}
            {rows.map((c) => {
              const age = clientAge(c, today);
              return (
                <tr key={c.id} className="row-link">
                  <td data-label="Client ID" className="whitespace-nowrap font-mono text-xs text-zinc-600">{clientReference(c.number)}</td>
                  <td data-label="">
                    <Link className="row-link-target font-medium" href={`/admin/clients/${c.id}`}>{c.name}</Link>
                    <p className="text-xs text-zinc-600">{[age !== null ? `${age} yrs` : null, c.gender].filter(Boolean).join(" · ") || "—"}</p>
                  </td>
                  <td data-label="Occupation · location">
                    <p>{c.occupation ?? "—"}</p>
                    <p className="text-xs text-zinc-600">{c.location ?? "—"}</p>
                  </td>
                  <td data-label="Education · marital">
                    <p>{c.education ?? "—"}</p>
                    <p className="text-xs text-zinc-600">{c.maritalStatus ?? "—"}</p>
                  </td>
                  <td data-label="Registered" className="whitespace-nowrap">
                    <p className="tabular-nums">{dateLabel(c.createdAt, tz)}</p>
                    <p className="text-xs text-zinc-600">{c.registeredByName ? `by ${c.registeredByName}` : "Booked online"}</p>
                  </td>
                  {contact && (
                    <td data-label="Phone · email" className="whitespace-nowrap">
                      <p className="tabular-nums">{c.phoneAsEntered ?? phoneLabel(c.phoneE164)}</p>
                      <p className="text-xs text-zinc-600">{c.email ?? "—"}</p>
                    </td>
                  )}
                  <td data-label="Psychologist" className="whitespace-nowrap">
                    {c.therapistName ? (
                      <>
                        <p>{c.therapistName}{!c.therapistActive && <span className="badge ml-1.5 border-red-300 text-red-700">Past</span>}</p>
                        {c.assignedByName && <p className="text-xs text-zinc-600">assigned by {c.assignedByName}</p>}
                      </>
                    ) : <span className="text-zinc-500">Unassigned</span>}
                  </td>
                  {caseStatus && <td data-label="Case history">{c.caseStatus ? <StatusBadge status={c.caseStatus} /> : <span className="badge border-dashed border-zinc-300 text-zinc-500">Not started</span>}</td>}
                  <td data-label="Sessions" className="whitespace-nowrap text-right tabular-nums">
                    <p>{c.sessionsDone} done</p>
                    {c.sessionsUpcoming > 0 && <p className="text-xs text-zinc-600">{c.sessionsUpcoming} upcoming</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-zinc-600">
        Showing {rows.length} client{rows.length === 1 ? "" : "s"}{rows.length === LIMIT ? `, the newest ${LIMIT}; search to find older ones` : ""}.
        {!contact && " Phone numbers and emails are hidden for your role."}
      </p>
    </>
  );
}
