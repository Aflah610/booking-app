import Link from "next/link";
import { REQUEST_STATUS_LABEL, type FollowUpListItem } from "@/features/follow-up-desk/follow-up-desk.dto";
import { dayLabel, timeLabel } from "@/lib/format";
import { KeepScroll } from "./KeepScroll";

export const FOLLOW_UP_VIEWS = { open: "Open", closed: "Booked or declined", all: "All" } as const;
export type FollowUpView = keyof typeof FOLLOW_UP_VIEWS;

/** Filter by the suggested day: quick ranges, or one day (`on`). */
export const DATE_FILTERS = { any: "Any date", today: "Today", week: "Next 7 days", overdue: "Overdue" } as const;
export type DateFilter = keyof typeof DATE_FILTERS;
export type FollowUpFilter = { when: DateFilter | "on"; on?: string };

const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Reads ?when= and ?on= into a filter and the suggested-date range it means (`today` is YYYY-MM-DD in the firm's zone). */
export function dateFilter(sp: { when?: string; on?: string }, today: string): FollowUpFilter & { from?: string; to?: string } {
  const on = isDay(sp.on);
  if (on) return { when: "on", on, from: on, to: on };
  const when = sp.when && sp.when in DATE_FILTERS ? (sp.when as DateFilter) : "any";
  if (when === "today") return { when, from: today, to: today };
  if (when === "week") return { when, from: today, to: plusDays(today, 6) };
  if (when === "overdue") return { when, to: plusDays(today, -1) };
  return { when };
}

const query = (view: FollowUpView, f: FollowUpFilter) => {
  const p = new URLSearchParams({ view });
  if (f.when === "on" && f.on) p.set("on", f.on);
  else if (f.when !== "any") p.set("when", f.when);
  return p.toString();
};

/** The left-hand list on the Follow-ups pages: one row per client, newest activity first, unread in bold. */
export function FollowUpList({ rows, view, activeId, tz, showPsychologist, filter = { when: "any" } }: { rows: FollowUpListItem[]; view: FollowUpView; activeId?: string; tz: string; showPsychologist: boolean; filter?: FollowUpFilter }) {
  return (
    <div className="card flex min-h-0 flex-col overflow-hidden">
      <nav className="flex gap-4 border-b border-zinc-200 px-4 pt-3 text-sm" aria-label="Which follow-ups">
        {Object.entries(FOLLOW_UP_VIEWS).map(([key, label]) => (
          <Link
            key={key}
            href={`/admin/follow-ups?${query(key as FollowUpView, filter)}`}
            aria-current={view === key ? "page" : undefined}
            className={`-mb-px border-b-2 pb-2.5 ${view === key ? "border-black font-medium text-black" : "border-transparent text-zinc-600 hover:text-black"}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-200 px-3 py-2" aria-label="Suggested date">
        {Object.entries(DATE_FILTERS).map(([key, label]) => (
          <Link
            key={key}
            href={`/admin/follow-ups?${query(view, { when: key as DateFilter })}`}
            aria-current={filter.when === key ? "true" : undefined}
            className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors ${filter.when === key ? "border-violet-500 bg-violet-50 font-medium text-violet-900" : "border-zinc-200 text-zinc-600 hover:border-zinc-400"}`}
          >
            {label}
          </Link>
        ))}
        <form action="/admin/follow-ups" className="ml-auto flex items-center gap-1">
          <input type="hidden" name="view" value={view} />
          <label className="sr-only" htmlFor="fu-on">Suggested for</label>
          <input
            id="fu-on"
            name="on"
            type="date"
            defaultValue={filter.on ?? ""}
            className={`rounded-md border px-1.5 py-0.5 text-xs ${filter.when === "on" ? "border-violet-500 bg-violet-50" : "border-zinc-200"}`}
          />
          <button type="submit" className="rounded-md border border-zinc-200 px-2 py-0.5 text-xs hover:border-zinc-400">Show</button>
        </form>
      </div>
      <KeepScroll className="min-h-0 flex-1 divide-y divide-zinc-100 overflow-y-auto">
        {rows.length === 0 && <li className="px-4 py-10 text-center text-sm text-zinc-600">{filter.when === "any" ? "Nothing here." : "No follow-ups suggested for these dates."}</li>}
        {rows.map((r) => (
          <li key={r.id}>
            <Link
              href={`/admin/follow-ups/${r.id}?${query(view, filter)}`}
              aria-current={r.id === activeId ? "page" : undefined}
              className={`block px-4 py-3 hover:bg-zinc-50 ${r.id === activeId ? "bg-zinc-100" : ""}`}
            >
              <div className="flex items-center gap-2">
                {r.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-red-600" aria-label="New message" />}
                <span className={`truncate ${r.unread ? "font-semibold" : "font-medium"}`}>{r.clientName}</span>
                <span className="ml-auto shrink-0 text-xs text-zinc-500">{dayLabel(r.lastMessageAt, tz)}, {timeLabel(r.lastMessageAt, tz)}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-600">
                {showPsychologist && <span className="truncate">{r.psychologistName}</span>}
                <span className="badge shrink-0 py-0 text-[11px]">{REQUEST_STATUS_LABEL[r.status]}</span>
                {r.suggestedOn && <span className="shrink-0 text-[11px]">for {dayLabel(new Date(`${r.suggestedOn}T12:00:00Z`), "UTC")}</span>}
              </div>
              <p className="mt-1 text-xs text-zinc-600">
                {r.lastService ? <span className="font-medium text-zinc-800">{r.lastService}</span> : "No session here yet"}
                {" · "}{r.sessionsDone} session{r.sessionsDone === 1 ? "" : "s"} done
              </p>
              {r.lastMessage && <p className={`mt-1 line-clamp-1 text-sm ${r.unread ? "text-black" : "text-zinc-600"}`}>{r.lastMessage}</p>}
            </Link>
          </li>
        ))}
      </KeepScroll>
    </div>
  );
}
