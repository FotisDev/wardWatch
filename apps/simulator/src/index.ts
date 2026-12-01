import { createClient } from "@supabase/supabase-js";
import { vitalsInput } from "@wardwatch/shared";
import { DEFAULT_DETERIORATION_CHANCE, newPatientState, step, type PatientState } from "./model";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SECRET_KEY in apps/simulator/.env");
  process.exit(1);
}

const TICK_MS = Number(process.env.SIM_TICK_MS ?? 5000);
const DETERIORATION_CHANCE = Number(process.env.SIM_DETERIORATION_CHANCE ?? DEFAULT_DETERIORATION_CHANCE);

const supabase = createClient(url, key, { auth: { persistSession: false } });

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
    if (!states.has(id)) states.set(id, newPatientState());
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
      return vitalsInput.parse({ patient_id: p.id, source: "simulator", ...step(state, { chance: DETERIORATION_CHANCE }) });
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
