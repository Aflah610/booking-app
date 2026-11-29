import { redirect } from "next/navigation";
import { app } from "@/features/container";
import { dayLabel, isoDay, timeLabel } from "@/lib/format";
import { requireStaff } from "@/lib/session";
import { PageHeader } from "@/components/Shell";
import { ReportsNav } from "@/components/ReportsNav";
import { clientReference } from "@/features/clients/clients.dto";
import { bookingReference } from "@/features/bookings/bookings.dto";

export const dynamic = "force-dynamic";
export const metadata = { title: "Incentives" };

/** From a psychologist's 4th session with the same client in a month, each further session earns the incentive. */
const FROM = 4;

export default async function IncentivesPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireStaff();
  if (me.accessRole !== "admin") redirect("/?error=forbidden");
  const s = await app().settings.get();
  const tz = s.timezone;
  const sp = await searchParams;
  const month = sp.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.month) ? sp.month : isoDay(new Date(), tz).slice(0, 7);
  const sessions = await app().reports.incentives(month);
  const monthLabel = new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  type Client = { id: string; name: string; number: number; sessions: number; earning: typeof sessions };
  const people = new Map<string, { name: string; sessions: number; earning: number; clients: Map<string, Client> }>();
  for (const x of sessions) {
    const p = people.get(x.staffId) ?? { name: x.staffName, sessions: 0, earning: 0, clients: new Map() };
    p.sessions += 1;
    const c = p.clients.get(x.clientId) ?? { id: x.clientId, name: x.clientName, number: x.clientNumber, sessions: 0, earning: [] };
    c.sessions += 1;
    if (x.nth >= FROM) {
      c.earning.push(x);
      p.earning += 1;
    }
    p.clients.set(x.clientId, c);
    people.set(x.staffId, p);
  }
  const list = [...people.values()].sort((a, b) => b.earning - a.earning || a.name.localeCompare(b.name));
  const total = list.reduce((n, p) => n + p.earning, 0);

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle={`Incentive sessions: from a psychologist's ${FROM}th session with the same client in a month. A client moved to another psychologist starts again at 1 with them.`}
      />
      <ReportsNav active="incentives" admin />
      <form className="mb-6 flex flex-wrap items-end gap-2" action="/admin/reports/incentives">
        <div>
          <label className="label" htmlFor="month">Month</label>
          <input className="input" id="month" name="month" type="month" defaultValue={month} />
        </div>
        <button className="btn-ghost" type="submit">Show</button>
      </form>

      <p className="mb-4 text-sm text-zinc-600">
        {monthLabel}: <span className="font-semibold text-black">{total}</span> incentive session{total === 1 ? "" : "s"} across {list.filter((p) => p.earning).length} psychologist{list.filter((p) => p.earning).length === 1 ? "" : "s"}.
        Only sessions that took place count (not cancelled, missed or unpaid).
      </p>

      {list.length === 0 && <p className="card p-6 text-sm text-zinc-600">No sessions held in {monthLabel} yet.</p>}

      <div className="grid gap-4">
        {list.map((p) => {
          const clients = [...p.clients.values()].sort((a, b) => b.earning.length - a.earning.length || b.sessions - a.sessions || a.name.localeCompare(b.name));
          return (
            <details key={p.name} className="card overflow-hidden" open={p.earning > 0}>
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3 px-5 py-4">
                <span className="font-semibold">{p.name}</span>
                <span className="flex flex-wrap gap-2 text-sm">
                  <span className="badge">{p.sessions} session{p.sessions === 1 ? "" : "s"} held</span>
                  <span className="badge">{p.clients.size} client{p.clients.size === 1 ? "" : "s"}</span>
                  <span className={`badge ${p.earning ? "border-violet-400 bg-violet-50 font-semibold text-violet-900" : ""}`}>{p.earning} incentive session{p.earning === 1 ? "" : "s"}</span>
                </span>
              </summary>
              <div className="overflow-x-auto border-t border-zinc-100">
                <table className="table">
                  <thead><tr><th>Client</th><th className="text-right">Sessions this month</th><th className="text-right">Incentive sessions</th><th>Which ones</th></tr></thead>
                  <tbody>
                    {clients.map((c) => (
                      <tr key={c.id}>
                        <td><span className="font-medium">{c.name}</span> <span className="font-mono text-xs text-zinc-500">{clientReference(c.number)}</span></td>
                        <td className="text-right tabular-nums">{c.sessions}</td>
                        <td className={`text-right tabular-nums ${c.earning.length ? "font-semibold text-violet-900" : "text-zinc-500"}`}>{c.earning.length}</td>
                        <td className="text-xs text-zinc-600">
                          {c.earning.length
                            ? c.earning.map((x) => `#${x.nth} ${dayLabel(x.startsAt, tz)} ${timeLabel(x.startsAt, tz)} (${bookingReference(s.bookingPrefix, x.bookingNumber)})`).join(" · ")
                            : "–"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      </div>
    </>
  );
}
