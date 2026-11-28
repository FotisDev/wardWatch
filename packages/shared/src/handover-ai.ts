// zod/v4 (bundled with zod 3.25) because the Anthropic SDK's structured-output helper expects v4 schemas.
import { z } from "zod/v4";
import type { Handover } from "./handover";
import { escalationState } from "./escalation";
import { bedLabel, type Locale } from "./locale";
import { observationPlan, type Monitoring, type VitalsSnapshot } from "./observations";
import type { Alert } from "./schemas";

/**
 * What Claude returns for an AI-drafted handover. Patients are identified by bed label only:
 * names and MRNs never leave WardWatch, and are added back after the response arrives.
 */
export const handoverDraftSchema = z.object({
  overview: z.string().describe("Two or three sentences on the state of the ward this shift."),
  patients: z.array(
    z.object({
      bed: z.string().describe("Bed label exactly as given in the input, e.g. 'Bed 3'."),
      priority: z.enum(["high", "medium", "low"]),
      situation: z.string().describe("What is happening now."),
      background: z.string().describe("Only what the data shows: admission time, monitoring, earlier alerts."),
      assessment: z.string().describe("Current NEWS2, trend and anything abnormal."),
      recommendation: z.string().describe("What the next shift should do, concretely."),
    }),
  ),
  ward_tasks: z.array(z.string()).describe("Outstanding actions across the ward, most urgent first."),
});
export type HandoverDraft = z.infer<typeof handoverDraftSchema>;

export const HANDOVER_SYSTEM_PROMPT = `You write nursing shift handover notes for a hospital ward, in SBAR form (situation, background, assessment, recommendation).

The input is JSON exported from WardWatch, a ward monitoring system that scores vital signs with NEWS2. Patients are identified only by bed.

Rules:
- Use only facts in the input. Do not invent diagnoses, medications, history or plans that the data does not show. If something a handover would normally cover is missing, leave it out rather than guess.
- Include every bed in the input, ordered by clinical priority: high = active alert, NEWS2 of 5 or more, a single parameter scoring 3, or a rising trend; medium = alerts earlier in the shift, observations overdue, or on oxygen; low = stable.
- Call out alerts that were escalated because nobody acknowledged them in time, alerts still open, overdue observations, supplemental oxygen and any level of consciousness other than alert.
- Keep each SBAR field to one or two short sentences, in plain UK clinical English. Give vital signs with units.
- ward_tasks lists concrete follow-ups for the next shift, most urgent first. Leave it empty if there are none.`;

/** The system prompt in the reader's language. Bed labels stay exactly as given, so names can be matched back. */
export function handoverSystemPrompt(locale: Locale = "en") {
  if (locale === "en") return HANDOVER_SYSTEM_PROMPT;
  return `${HANDOVER_SYSTEM_PROMPT}
- Write every text field in Danish, as a Danish nurse would in a handover (for example "NEWS2 7, stigende", "iltbehandling 2 l/min" only if the data says so). Keep the bed values exactly as in the input, e.g. "Bed 3", and keep the priority values in English.`;
}

export type HandoverInputPatient = {
  id: string;
  bed: string | null;
  admitted_at: string;
  monitoring: Monitoring;
  latest: VitalsSnapshot | null;
};

const minutesBetween = (a: string, b: string) => Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000);

/**
 * Builds the JSON sent to Claude: one entry per bed with vitals, trend, alerts and observation status.
 * Deliberately has no names or MRNs.
 */
export function buildHandoverInput(input: {
  wardName: string;
  handover: Handover;
  patients: HandoverInputPatient[];
  alerts: Alert[];
  now: Date;
}) {
  const { handover, now } = input;
  const byId = new Map(input.patients.map((p) => [p.id, p]));

  const beds = handover.patients.map((h) => {
    const p = byId.get(h.patient.id);
    const latest = p?.latest ?? null;
    const plan = p?.monitoring === "spot" ? observationPlan(latest, now) : null;
    const alerts = input.alerts
      .filter((a) => a.patient_id === h.patient.id)
      .map((a) => ({
        severity: a.severity,
        news2: a.score,
        raised_at: a.created_at,
        status: a.status,
        minutes_to_acknowledge: a.acknowledged_at ? minutesBetween(a.created_at, a.acknowledged_at) : null,
        escalated_to: escalationState(a, now).escalatedTo,
      }));

    return {
      bed: h.patient.bed ?? "No bed",
      admitted_at: p?.admitted_at ?? null,
      monitoring: p?.monitoring === "spot" ? "spot checks" : "continuous bedside monitor",
      latest_observation: latest && {
        recorded_at: latest.recorded_at,
        news2: latest.score,
        heart_rate_bpm: latest.heart_rate,
        respiratory_rate_per_min: latest.resp_rate,
        spo2_percent: latest.spo2,
        systolic_bp_mmhg: latest.systolic_bp,
        temperature_c: Number(latest.temperature),
        on_supplemental_oxygen: latest.on_oxygen ?? false,
        consciousness: latest.consciousness ?? "alert",
      },
      news2_this_shift: { trend: h.trend, peak: h.maxScore, latest: h.latestScore },
      alerts_this_shift: alerts,
      observations:
        plan &&
        (plan.status === "none"
          ? { status: "none recorded yet" }
          : {
              frequency: plan.frequency,
              status: plan.status,
              due_at: plan.dueAt?.toISOString() ?? null,
              minutes_until_due: plan.minutesLeft,
            }),
    };
  });

  return {
    ward: input.wardName,
    shift: { from: handover.since, to: handover.until, generated_at: now.toISOString() },
    totals: handover.totals,
    beds,
  };
}

/** Plain-text version of a draft, with names put back, for copying into other systems. */
export function draftToText(
  draft: HandoverDraft,
  nameOf: (bed: string) => string | null,
  title: string,
  locale: Locale = "en",
): string {
  const da = locale === "da";
  const priority = { high: da ? "høj" : "high", medium: da ? "middel" : "medium", low: da ? "lav" : "low" };
  const lines = [title, "", draft.overview, ""];
  for (const p of draft.patients) {
    const name = nameOf(p.bed);
    lines.push(`${bedLabel(p.bed, locale)}${name ? ` · ${name}` : ""} [${priority[p.priority]}]`);
    lines.push(`S: ${p.situation}`, `B: ${p.background}`, `A: ${p.assessment}`, `R: ${p.recommendation}`, "");
  }
  if (draft.ward_tasks.length) {
    lines.push(da ? "Opgaver på afsnittet:" : "Ward tasks:", ...draft.ward_tasks.map((t) => `- ${t}`), "");
  }
  lines.push(da ? "AI-udkast fra WardWatch-data. Kontrolleret af: ________" : "AI draft from WardWatch data. Checked by: ________");
  return lines.join("\n");
}
