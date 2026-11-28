import { describe, expect, it } from "vitest";
import {
  describePlan,
  ewsBreakdown,
  ewsRisk,
  formatMinutes,
  observationPlan,
  type VitalsSnapshot,
} from "./observations";

const normal = { heart_rate: 75, resp_rate: 15, spo2: 98, systolic_bp: 125, temperature: 36.8 };
const at = (iso: string, over: Partial<VitalsSnapshot> = {}): VitalsSnapshot => ({
  recorded_at: iso,
  ...normal,
  score: null,
  ...over,
});
const now = new Date("2026-11-28T12:00:00Z");

describe("ewsBreakdown", () => {
  it("scores normal vitals as 0", () => {
    expect(ewsBreakdown(normal)).toMatchObject({ total: 0, maxSingle: 0 });
  });
  it("matches the Postgres scoring for a sick patient", () => {
    // rr 27 → 3, spo2 88 → 3, sbp 88 → 3, hr 135 → 3, temp 39.4 → 2
    expect(ewsBreakdown({ heart_rate: 135, resp_rate: 27, spo2: 88, systolic_bp: 88, temperature: 39.4 })).toMatchObject({
      total: 14,
      maxSingle: 3,
    });
  });
  it("scores supplemental oxygen as 2", () => {
    const b = ewsBreakdown({ ...normal, on_oxygen: true });
    expect(b.total).toBe(2);
    expect(b.parts.on_oxygen).toBe(2);
  });
  it("scores any consciousness other than alert as 3, making it a single-parameter red flag", () => {
    for (const c of ["confusion", "voice", "pain", "unresponsive"] as const) {
      expect(ewsBreakdown({ ...normal, consciousness: c })).toMatchObject({ total: 3, maxSingle: 3 });
    }
  });
});

describe("ewsRisk", () => {
  it("follows the NEWS2 risk bands", () => {
    expect(ewsRisk(0, 0)).toBe("low");
    expect(ewsRisk(3, 3)).toBe("low-medium");
    expect(ewsRisk(5, 2)).toBe("medium");
    expect(ewsRisk(7, 3)).toBe("high");
  });
});

describe("observationPlan", () => {
  it("has nothing to plan without a reading", () => {
    expect(observationPlan(null, now).status).toBe("none");
  });

  it("is 12-hourly at score 0", () => {
    const p = observationPlan(at("2026-11-28T08:00:00Z"), now);
    expect(p.frequency).toBe("12-hourly");
    expect(p.dueAt?.toISOString()).toBe("2026-11-28T20:00:00.000Z");
    expect(p.status).toBe("ok");
    expect(p.minutesLeft).toBe(480);
  });

  it("is 4-hourly at score 1-4", () => {
    const p = observationPlan(at("2026-11-28T08:30:00Z", { heart_rate: 100 }), now);
    expect(p.frequency).toBe("4-hourly");
    expect(p.status).toBe("due-soon"); // due 12:30, 30 minutes left
  });

  it("is hourly when a single vital scores 3, even with a low total", () => {
    const p = observationPlan(at("2026-11-28T11:00:00Z", { spo2: 90 }), now);
    expect(p.frequency).toBe("hourly");
    // Due exactly now: not overdue yet, but due soon.
    expect(p.status).toBe("due-soon");
    expect(p.minutesLeft).toBe(0);
  });

  it("prefers the stored score over recomputing", () => {
    expect(observationPlan(at("2026-11-28T11:50:00Z", { score: 6 }), now).frequency).toBe("hourly");
    expect(observationPlan(at("2026-11-28T11:50:00Z", { score: 8 }), now).frequency).toBe("continuous");
  });

  it("flags overdue readings", () => {
    const p = observationPlan(at("2026-11-28T11:30:00Z", { score: 7 }), now);
    expect(p.status).toBe("overdue");
    expect(p.minutesLeft).toBe(-15);
    expect(describePlan(p)).toBe("Obs overdue by 15m");
  });
});

describe("formatMinutes", () => {
  it("formats hours and minutes", () => {
    expect(formatMinutes(45)).toBe("45m");
    expect(formatMinutes(125)).toBe("2h 05m");
    expect(formatMinutes(-90)).toBe("1h 30m");
  });
});
