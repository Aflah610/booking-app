import { LEAD_TEMPERATURE_LABEL, type LeadTemperature } from "@/features/leads/leads.dto";

const TONE: Record<LeadTemperature, string> = {
  hot: "border-red-300 bg-red-50 text-red-800",
  warm: "border-amber-300 bg-amber-50 text-amber-900",
  cold: "border-sky-300 bg-sky-50 text-sky-900",
};

/** Hot, Warm or Cold; nothing while the lead hasn't been judged. */
export function TemperatureBadge({ value }: { value: LeadTemperature | null }) {
  return value ? <span className={`badge ${TONE[value]}`}>{LEAD_TEMPERATURE_LABEL[value]}</span> : null;
}
