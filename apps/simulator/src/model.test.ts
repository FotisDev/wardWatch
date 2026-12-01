import { ewsBreakdown, vitalsInput } from "@wardwatch/shared";
import { describe, expect, it } from "vitest";
import {
  EPISODE_MAX_TICKS,
  EPISODE_MIN_TICKS,
  MIN_SEVERITY,
  newPatientState,
  startEpisode,
  step,
  type PatientState,
  type Rng,
  type Vitals,
} from "./model";

/** Seeded generator (mulberry32) so every run sees the same numbers. */
function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const news2 = (v: Vitals) => ewsBreakdown(v).total;
const CRITICAL = 7;
const HIGH = 5;
const SEEDS = [1, 2, 3, 42, 1234, 99999];

/** Runs `ticks` steps with no new episodes starting and returns every reading. */
function run(state: PatientState, ticks: number, rng: Rng): Vitals[] {
  return Array.from({ length: ticks }, () => step(state, { chance: 0, rng }));
}

function episode(severity: number, rng: Rng): PatientState {
  const state = newPatientState();
  state.deteriorating = EPISODE_MAX_TICKS;
  state.severity = severity;
  return state;
}

describe("simulator model", () => {
  it.each(SEEDS)("keeps a healthy patient out of alert range (seed %i)", (seed) => {
    const readings = run(newPatientState(), 2000, seeded(seed));
    for (const r of readings) expect(news2(r)).toBeLessThan(HIGH);
  });

  it.each(SEEDS)("produces readings the database accepts (seed %i)", (seed) => {
    const rng = seeded(seed);
    const state = episode(1, rng);
    for (const r of [...run(state, 300, rng), ...run(newPatientState(), 300, rng)]) {
      expect(() => vitalsInput.parse({ patient_id: crypto.randomUUID(), source: "simulator", ...r })).not.toThrow();
    }
  });

  it.each(SEEDS)("does not turn critical within the first minute, even at full severity (seed %i)", (seed) => {
    const rng = seeded(seed);
    const readings = run(episode(1, rng), 12, rng); // 12 ticks × 5 s
    for (const r of readings) expect(news2(r)).toBeLessThan(CRITICAL);
  });

  it.each(SEEDS)("reaches critical eventually at full severity (seed %i)", (seed) => {
    const rng = seeded(seed);
    const readings = run(episode(1, rng), EPISODE_MAX_TICKS, rng);
    expect(Math.max(...readings.map(news2))).toBeGreaterThanOrEqual(CRITICAL);
  });

  it.each(SEEDS)("keeps a mild episode below the high alert (seed %i)", (seed) => {
    const rng = seeded(seed);
    const readings = run(episode(MIN_SEVERITY, rng), EPISODE_MAX_TICKS, rng);
    for (const r of readings) expect(news2(r)).toBeLessThan(HIGH);
  });

  it.each(SEEDS)("recovers after the episode ends (seed %i)", (seed) => {
    const rng = seeded(seed);
    const state = episode(1, rng);
    run(state, EPISODE_MAX_TICKS, rng);
    expect(state.deteriorating).toBe(0);
    const recovery = run(state, 200, rng); // about 17 minutes
    expect(news2(recovery.at(-1)!)).toBeLessThan(HIGH);
  });

  it("starts episodes with a length and severity in range", () => {
    const rng = seeded(7);
    for (let i = 0; i < 1000; i++) {
      const state = newPatientState();
      startEpisode(state, rng);
      expect(state.deteriorating).toBeGreaterThanOrEqual(EPISODE_MIN_TICKS);
      expect(state.deteriorating).toBeLessThanOrEqual(EPISODE_MAX_TICKS);
      expect(state.severity).toBeGreaterThanOrEqual(MIN_SEVERITY);
      expect(state.severity).toBeLessThanOrEqual(1);
    }
  });

  it("makes most episodes mild", () => {
    const rng = seeded(8);
    const severities = Array.from({ length: 2000 }, () => {
      const state = newPatientState();
      startEpisode(state, rng);
      return state.severity;
    });
    const severe = severities.filter((s) => s >= 0.5).length / severities.length;
    expect(severe).toBeLessThan(0.5);
  });

  it("never starts an episode when the chance is 0", () => {
    const state = newPatientState();
    run(state, 5000, seeded(9));
    expect(state.deteriorating).toBe(0);
  });

  it("starts episodes at about the configured rate", () => {
    const rng = seeded(10);
    const state = newPatientState();
    let episodes = 0;
    for (let i = 0; i < 200_000; i++) {
      const before = state.deteriorating;
      step(state, { chance: 0.002, rng });
      if (before === 0 && state.deteriorating > 0) episodes++;
    }
    // Ticks spent inside an episode can't start a new one, so the rate is a bit under 0.002.
    const perTick = episodes / 200_000;
    expect(perTick).toBeGreaterThan(0.001);
    expect(perTick).toBeLessThan(0.002);
  });
});
