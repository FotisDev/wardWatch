import type { VitalsInput } from "@wardwatch/shared";

/**
 * How simulated vitals move from one tick to the next.
 * Kept free of I/O so it can be tested without a database.
 */

export type Vitals = Omit<VitalsInput, "patient_id" | "recorded_at" | "source" | "on_oxygen" | "consciousness">;

/** Returns a number in [0, 1), like Math.random. Tests pass a seeded one. */
export type Rng = () => number;

export const healthy: Vitals = { heart_rate: 75, resp_rate: 15, spo2: 98, systolic_bp: 125, temperature: 36.8 };
export const sick: Vitals = { heart_rate: 135, resp_rate: 27, spo2: 88, systolic_bp: 88, temperature: 39.4 };

/** Per patient, per tick. 0.002 at 5 s ticks is roughly one episode every 40 minutes. */
export const DEFAULT_DETERIORATION_CHANCE = 0.002;

/** Episodes last 60 to 119 ticks: 5 to 10 minutes at 5 s ticks. */
export const EPISODE_MIN_TICKS = 60;
export const EPISODE_MAX_TICKS = 119;

/** Severity runs from MIN_SEVERITY (mild) to 1 (heads all the way to `sick`). */
export const MIN_SEVERITY = 0.25;

/** Fraction of the gap to the target closed each tick. 0.03 is about 2 minutes to get halfway at 5 s ticks. */
const PULL_WORSENING = 0.03;
const PULL_RECOVERING = 0.05;

const NOISE: Vitals = { heart_rate: 3, resp_rate: 1, spo2: 0.7, systolic_bp: 4, temperature: 0.1 };

export interface PatientState {
  current: Vitals;
  /** Ticks left in the current episode. 0 means not deteriorating. */
  deteriorating: number;
  /** How far towards `sick` this episode heads: 0 is healthy, 1 is critical. */
  severity: number;
}

export function newPatientState(): PatientState {
  return { current: { ...healthy }, deteriorating: 0, severity: 0 };
}

/** Starts an episode. Most are mild; squaring the random number makes severe ones rarer. */
export function startEpisode(state: PatientState, rng: Rng = Math.random) {
  state.deteriorating = EPISODE_MIN_TICKS + Math.floor(rng() * (EPISODE_MAX_TICKS - EPISODE_MIN_TICKS + 1));
  state.severity = MIN_SEVERITY + rng() ** 2 * (1 - MIN_SEVERITY);
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Advances one tick and returns the rounded reading to store. */
export function step(
  state: PatientState,
  { chance = DEFAULT_DETERIORATION_CHANCE, rng = Math.random }: { chance?: number; rng?: Rng } = {},
): Vitals {
  const worsening = state.deteriorating > 0;
  const pull = worsening ? PULL_WORSENING : PULL_RECOVERING;
  const next = {} as Vitals;
  for (const k of Object.keys(healthy) as (keyof Vitals)[]) {
    const target = worsening ? healthy[k] + (sick[k] - healthy[k]) * state.severity : healthy[k];
    const jitter = (rng() - 0.5) * 2 * NOISE[k];
    next[k] = state.current[k] + (target - state.current[k]) * pull + jitter;
  }
  state.current = next;
  if (worsening) state.deteriorating--;
  else if (rng() < chance) startEpisode(state, rng);

  return {
    heart_rate: Math.round(clamp(next.heart_rate, 30, 220)),
    resp_rate: Math.round(clamp(next.resp_rate, 5, 50)),
    spo2: Math.round(clamp(next.spo2, 70, 100)),
    systolic_bp: Math.round(clamp(next.systolic_bp, 60, 240)),
    temperature: Math.round(clamp(next.temperature, 34, 42) * 10) / 10,
  };
}
