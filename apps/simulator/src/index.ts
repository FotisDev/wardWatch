import { createClient } from "@supabase/supabase-js";
import { vitalsInput, type VitalsInput } from "@wardwatch/shared";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in apps/simulator/.env");
  process.exit(1);
}

const TICK_MS = Number(process.env.SIM_TICK_MS ?? 5000);
// Per patient, per tick. 0.002 at 5 s ticks is roughly one episode every 40 minutes.
const DETERIORATION_CHANCE = Number(process.env.SIM_DETERIORATION_CHANCE ?? 0.002);

const supabase = createClient(url, key, { auth: { persistSession: false } });

type Vitals = Omit<VitalsInput, "patient_id" | "recorded_at" | "source" | "on_oxygen" | "consciousness">;

const healthy: Vitals = { heart_rate: 75, resp_rate: 15, spo2: 98, systolic_bp: 125, temperature: 36.8 };
const sick: Vitals = { heart_rate: 135, resp_rate: 27, spo2: 88, systolic_bp: 88, temperature: 39.4 };

interface PatientState {
  current: Vitals;
  /** Ticks left in the current episode. */
  deteriorating: number;
  /** How far towards `sick` this episode heads: 0 is healthy, 1 is critical. */
  severity: number;
}

const jitter = (n: number) => (Math.random() - 0.5) * 2 * n;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function step(state: PatientState): Vitals {
  const worsening = state.deteriorating > 0;
  // Slow drift: about 2 minutes to get halfway to the target at 5 s ticks.
  const pull = worsening ? 0.03 : 0.05;
  const next = {} as Vitals;
  for (const k of Object.keys(healthy) as (keyof Vitals)[]) {
    const noise = { heart_rate: 3, resp_rate: 1, spo2: 0.7, systolic_bp: 4, temperature: 0.1 }[k];
    const target = worsening ? healthy[k] + (sick[k] - healthy[k]) * state.severity : healthy[k];
    next[k] = state.current[k] + (target - state.current[k]) * pull + jitter(noise);
  }
  state.current = next;
  if (worsening) state.deteriorating--;
  else if (Math.random() < DETERIORATION_CHANCE) {
    // Episodes last 5 to 10 minutes. Most stay mild; only some become critical.
    state.deteriorating = 60 + Math.floor(Math.random() * 60);
    state.severity = 0.25 + Math.random() ** 2 * 0.75;
  }

  return {
    heart_rate: Math.round(clamp(next.heart_rate, 30, 220)),
    resp_rate: Math.round(clamp(next.resp_rate, 5, 50)),
    spo2: Math.round(clamp(next.spo2, 70, 100)),
    systolic_bp: Math.round(clamp(next.systolic_bp, 60, 240)),
    temperature: Math.round(clamp(next.temperature, 34, 42) * 10) / 10,
  };
}

type Patient = { id: string; display_name: string };

/** Only patients on a bedside monitor stream readings. Spot-check patients wait for a nurse. */
async function monitoredPatients(): Promise<Patient[]> {
  const { data, error } = await supabase
    .from("patients")
    .select("id, display_name")
    .is("discharged_at", null)
    .eq("monitoring", "continuous");
  if (error) throw error;
  return data ?? [];
}

async function main() {
  let patients = await monitoredPatients();
  if (!patients.length) {
    console.error("No admitted patients on continuous monitoring. Seed the database first.");
    process.exit(1);
  }

  const states = new Map<string, PatientState>();
  const stateFor = (id: string) => {
    if (!states.has(id)) states.set(id, { current: { ...healthy }, deteriorating: 0, severity: 0 });
    return states.get(id)!;
  };
  console.log(`Simulating ${patients.length} monitored patients every ${TICK_MS} ms. Ctrl+C to stop.`);

  // Pick up admissions, discharges and monitoring changes made in the app.
  setInterval(async () => {
    try {
      const next = await monitoredPatients();
      if (next.map((p) => p.id).join() !== patients.map((p) => p.id).join()) {
        console.log(`Now monitoring ${next.length} patients.`);
      }
      patients = next;
    } catch (e) {
      console.error("refresh failed:", e instanceof Error ? e.message : e);
    }
  }, 60_000);

  const tick = async () => {
    if (!patients.length) return;
    const rows = patients.map((p) => {
      const state = stateFor(p.id);
      return vitalsInput.parse({ patient_id: p.id, source: "simulator", ...step(state) });
    });
    const { error } = await supabase.from("vitals").insert(rows);
    if (error) return console.error("insert failed:", error.message);

    const worsening = patients.filter((p) => stateFor(p.id).deteriorating > 0).map((p) => p.display_name);
    console.log(`${new Date().toLocaleTimeString()}  ${rows.length} readings` +
      (worsening.length ? `  deteriorating: ${worsening.join(", ")}` : ""));
  };

  await tick();
  setInterval(tick, TICK_MS);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
