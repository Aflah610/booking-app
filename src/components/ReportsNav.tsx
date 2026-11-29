import Link from "next/link";

const TABS = [
  ["overview", "Overview", "/admin/reports"],
  ["therapists", "Therapist performance", "/admin/reports/therapists"],
  ["incentives", "Incentives", "/admin/reports/incentives"],
] as const;

/** The two Reports screens, side by side. */
export function ReportsNav({ active, admin = false }: { active: (typeof TABS)[number][0]; admin?: boolean }) {
  return (
    <nav className="tabs" aria-label="Reports">
      {TABS.filter(([key]) => key !== "incentives" || admin).map(([key, label, href]) => (
        <Link key={key} href={href} className={`tab ${key === active ? "tab-active" : ""}`}>{label}</Link>
      ))}
    </nav>
  );
}
