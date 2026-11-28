import { describe, expect, it } from "vitest";
import { buildHandover, type HandoverPatient } from "./handover";
import { buildHandoverInput, draftToText, handoverDraftSchema } from "./handover-ai";
import type { Alert } from "./schemas";

const now = new Date("2026-11-28T15:00:00Z");
const since = new Date("2026-11-28T07:00:00Z");

const patients: HandoverPatient[] = [
  { id: "p1", display_name: "A. Jensen", bed: "Bed 1" },
  { id: "p2", display_name: "M. Nielsen", bed: "Bed 2" },
];
const alert: Alert = {
  id: crypto.randomUUID(),
  patient_id: "p1",
  ward_id: "w1",
  vitals_id: null,
  kind: "early_warning",
  severity: "critical",
  score: 8,
  message: "",
  status: "open",
  created_at: "2026-11-28T14:30:00Z",
  acknowledged_by: null,
  acknowledged_at: null,
  resolved_at: null,
  open_since: "2026-11-28T14:30:00Z",
  escalation_level: 2,
  escalated_at: "2026-11-28T14:40:00Z",
};

function input() {
  const handover = buildHandover({ patients, alerts: [alert], scores: [], since, until: now });
  return buildHandoverInput({
    wardName: "Cardiology",
    handover,
    alerts: [alert],
    now,
    patients: [
      {
        id: "p1",
        bed: "Bed 1",
        admitted_at: "2026-11-20T10:00:00Z",
        monitoring: "continuous",
        latest: {
          recorded_at: "2026-11-28T14:59:00Z",
          heart_rate: 128,
          resp_rate: 25,
          spo2: 90,
          systolic_bp: 95,
          temperature: 38.6,
          on_oxygen: true,
          consciousness: "confusion",
          score: 14,
        },
      },
      { id: "p2", bed: "Bed 2", admitted_at: "2026-11-27T10:00:00Z", monitoring: "spot", latest: null },
    ],
  });
}

describe("buildHandoverInput", () => {
  it("never includes patient names or MRNs", () => {
    const json = JSON.stringify(input());
    expect(json).not.toContain("Jensen");
    expect(json).not.toContain("Nielsen");
    expect(json).not.toMatch(/MRN|p1|p2/);
  });

  it("describes each bed with vitals, alerts and escalation", () => {
    const beds = input().beds;
    const bed1 = beds.find((b) => b.bed === "Bed 1")!;
    expect(bed1.latest_observation).toMatchObject({ news2: 14, on_supplemental_oxygen: true, consciousness: "confusion" });
    expect(bed1.alerts_this_shift[0]).toMatchObject({ severity: "critical", status: "open", escalated_to: "on-call team" });
    expect(bed1.observations).toBeNull(); // continuous monitor: no spot-check schedule
  });

  it("flags spot-check patients with no observations", () => {
    expect(input().beds.find((b) => b.bed === "Bed 2")!.observations).toEqual({ status: "none recorded yet" });
  });
});

describe("draftToText", () => {
  it("puts names back next to bed labels", () => {
    const draft = handoverDraftSchema.parse({
      overview: "Busy shift.",
      patients: [
        {
          bed: "Bed 1",
          priority: "high",
          situation: "Critical alert open.",
          background: "Admitted 20/11.",
          assessment: "NEWS2 14.",
          recommendation: "Medical review now.",
        },
      ],
      ward_tasks: ["Acknowledge Bed 1 alert"],
    });
    const text = draftToText(draft, (bed) => (bed === "Bed 1" ? "A. Jensen" : null), "Handover: Cardiology");
    expect(text).toContain("Bed 1 · A. Jensen [high]");
    expect(text).toContain("R: Medical review now.");
    expect(text).toContain("- Acknowledge Bed 1 alert");
  });
});
