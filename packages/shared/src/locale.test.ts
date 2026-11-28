import { describe, expect, it } from "vitest";
import { describeAudit, type AuditEntry } from "./audit";
import { buildHandover, handoverToText } from "./handover";
import { bedLabel, frequencyLabel, intlTag } from "./locale";
import { describePlan, formatMinutes, observationPlan } from "./observations";

const entry = (action: string, details: Record<string, unknown> = {}): AuditEntry => ({
  id: 1,
  at: "2026-11-28T09:00:00Z",
  actor_id: null,
  ward_id: "w1",
  action,
  entity: action.split(".")[0]!,
  entity_id: "x",
  details,
});

describe("Danish", () => {
  it("translates bed labels and keeps unusual ones", () => {
    expect(bedLabel("Bed 3", "da")).toBe("Seng 3");
    expect(bedLabel("Bed 3", "en")).toBe("Bed 3");
    expect(bedLabel("Isolation A", "da")).toBe("Isolation A");
    expect(bedLabel(null, "da")).toBe("Ingen seng");
  });

  it("uses Danish number and date formats", () => {
    expect(intlTag("da")).toBe("da-DK");
    expect((37.9).toLocaleString(intlTag("da"), { minimumFractionDigits: 1 })).toBe("37,9");
  });

  it("describes audit events", () => {
    expect(describeAudit(entry("alert.created", { severity: "critical", score: 9 }), "Seng 1", "da")).toBe(
      "Kritisk alarm for Seng 1 (score 9)",
    );
    expect(describeAudit(entry("patient.moved", { from_bed: "Bed 4", to_bed: "Bed 3", transfer: true }), "B. Holm", "da")).toBe(
      "B. Holm overflyttet fra et andet afsnit (Seng 4 → Seng 3)",
    );
    expect(describeAudit(entry("alert.unacknowledged", { minutes_open: 12, level: 1 }), "Seng 2", "da")).toBe(
      "Alarm for Seng 2 ikke kvitteret efter 12 min: eskaleret til ansvarshavende sygeplejerske",
    );
  });

  it("describes the observation schedule", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    const plan = observationPlan(
      { recorded_at: "2026-11-28T11:30:00Z", heart_rate: 80, resp_rate: 16, spo2: 97, systolic_bp: 120, temperature: 37, score: 8 },
      now,
    );
    expect(describePlan(plan, "da")).toBe("Måling forsinket 15m");
    expect(frequencyLabel(plan.frequency, "da")).toBe("kontinuerligt");
    expect(formatMinutes(125, "da")).toBe("2t 05m");
  });

  it("exports the handover as Danish text", () => {
    const h = buildHandover({
      patients: [{ id: "p1", display_name: "A. Jensen", bed: "Bed 1" }],
      alerts: [],
      scores: [],
      since: new Date("2026-11-28T07:00:00Z"),
      until: new Date("2026-11-28T15:00:00Z"),
    });
    const text = handoverToText(h, "Kardiologi", "Europe/Copenhagen", "da");
    expect(text).toContain("Overlevering: Kardiologi");
    expect(text).toContain("Seng 1 A. Jensen");
  });
});
