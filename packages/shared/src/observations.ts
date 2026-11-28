import type { Locale } from "./locale";
import type { Consciousness } from "./schemas";

export type Monitoring = "continuous" | "spot";

export type VitalsSnapshot = {
  recorded_at: string;
  heart_rate: number;
  resp_rate: number;
  spo2: number;
  systolic_bp: number;
  temperature: number;
  on_oxygen?: boolean;
  consciousness?: Consciousness;
  score: number | null;
};

export type EwsParts = {
  resp_rate: number;
  spo2: number;
  on_oxygen: number;
  systolic_bp: number;
  heart_rate: number;
  consciousness: number;
  temperature: number;
};

/**
 * NEWS2 sub-scores, mirroring public.early_warning_score in Postgres.
 * The database stores only the total; the schedule also needs to know if any single parameter scored 3,
 * and the entry form shows which ones contribute.
 */
export function ewsBreakdown(v: Omit<VitalsSnapshot, "recorded_at" | "score">) {
  const rr = v.resp_rate;
  const spo2 = v.spo2;
  const sbp = v.systolic_bp;
  const hr = v.heart_rate;
  const temp = Number(v.temperature);
  const parts: EwsParts = {
    resp_rate: rr <= 8 ? 3 : rr <= 11 ? 1 : rr <= 20 ? 0 : rr <= 24 ? 2 : 3,
    spo2: spo2 <= 91 ? 3 : spo2 <= 93 ? 2 : spo2 <= 95 ? 1 : 0,
    on_oxygen: v.on_oxygen ? 2 : 0,
    systolic_bp: sbp <= 90 ? 3 : sbp <= 100 ? 2 : sbp <= 110 ? 1 : sbp <= 219 ? 0 : 3,
    heart_rate: hr <= 40 ? 3 : hr <= 50 ? 1 : hr <= 90 ? 0 : hr <= 110 ? 1 : hr <= 130 ? 2 : 3,
    consciousness: (v.consciousness ?? "alert") === "alert" ? 0 : 3,
    temperature: temp <= 35 ? 3 : temp <= 36 ? 1 : temp <= 38 ? 0 : temp <= 39 ? 1 : 2,
  };
  const values = Object.values(parts);
  return { total: values.reduce((a, b) => a + b, 0), maxSingle: Math.max(...values), parts };
}

/** The NEWS2 clinical risk band for a total and its highest single parameter. */
export function ewsRisk(total: number, maxSingle: number): "low" | "low-medium" | "medium" | "high" {
  if (total >= 7) return "high";
  if (total >= 5) return "medium";
  if (maxSingle === 3) return "low-medium";
  return "low";
}

export type ObservationStatus = "ok" | "due-soon" | "overdue" | "none";

export type ObservationPlan = {
  /** Minimum time between observations for this risk level. */
  intervalMinutes: number;
  /** Plain-language frequency, e.g. "4-hourly". */
  frequency: string;
  dueAt: Date | null;
  status: ObservationStatus;
  /** Minutes until due (positive) or past due (negative). Null when nothing was ever recorded. */
  minutesLeft: number | null;
};

/**
 * Minimum observation frequency from the NEWS2 clinical response table (Royal College of Physicians):
 * 0 → 12-hourly, 1–4 → 4–6-hourly (we use 4), a 3 in any single vital or 5–6 → hourly,
 * 7+ → continuous monitoring (here: at least every 15 minutes).
 */
export function observationPlan(last: VitalsSnapshot | null, now: Date): ObservationPlan {
  if (!last) {
    return { intervalMinutes: 0, frequency: "no observations yet", dueAt: null, status: "none", minutesLeft: null };
  }
  const { total: computed, maxSingle } = ewsBreakdown(last);
  const total = last.score ?? computed;

  const [intervalMinutes, frequency] =
    total >= 7
      ? [15, "continuous"]
      : total >= 5 || maxSingle === 3
        ? [60, "hourly"]
        : total >= 1
          ? [240, "4-hourly"]
          : [720, "12-hourly"];

  const dueAt = new Date(new Date(last.recorded_at).getTime() + intervalMinutes * 60_000);
  const minutesLeft = Math.round((dueAt.getTime() - now.getTime()) / 60_000);
  // "Due soon" in the last third of the interval, capped at 30 minutes.
  const soon = Math.min(30, intervalMinutes / 3);
  const status: ObservationStatus = minutesLeft < 0 ? "overdue" : minutesLeft <= soon ? "due-soon" : "ok";

  return { intervalMinutes, frequency, dueAt, status, minutesLeft };
}

/** "2h 05m", "45m" (Danish: "2t 05m") */
export function formatMinutes(total: number, locale: Locale = "en") {
  const m = Math.abs(Math.round(total));
  const h = Math.floor(m / 60);
  const hourUnit = locale === "da" ? "t" : "h";
  return h ? `${h}${hourUnit} ${String(m % 60).padStart(2, "0")}m` : `${m}m`;
}

export function describePlan(plan: ObservationPlan, locale: Locale = "en") {
  const da = locale === "da";
  if (plan.status === "none") return da ? "Ingen målinger registreret" : "No observations recorded";
  if (plan.minutesLeft == null) return "";
  const time = formatMinutes(plan.minutesLeft, locale);
  if (plan.status === "overdue") return da ? `Måling forsinket ${time}` : `Obs overdue by ${time}`;
  return da ? `Næste måling om ${time}` : `Next obs in ${time}`;
}
