import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildHandover,
  type HandoverInputPatient,
  type HandoverPatient,
  type Monitoring,
  type VitalsSnapshot,
  type WardWatchApi,
} from "@wardwatch/shared";
import type { Ward } from "./session";

type PatientRow = {
  id: string;
  display_name: string;
  admitted_at: string;
  monitoring: Monitoring;
  bed: { label: string } | null;
};

/** Everything the handover page and the AI draft need for one ward and shift window. */
export async function loadHandoverData(supabase: SupabaseClient, api: WardWatchApi, ward: Ward, hours: number) {
  const until = new Date();
  const since = new Date(until.getTime() - hours * 3_600_000);

  const [{ data }, alerts, scores] = await Promise.all([
    supabase
      .from("patients")
      .select("id, display_name, admitted_at, monitoring, bed:beds(label)")
      .eq("ward_id", ward.id)
      .is("discharged_at", null),
    api.alertsForShift(ward.id, since),
    api.scoreSummary(ward.id, since),
  ]);
  const rows = (data ?? []) as unknown as PatientRow[];

  const latest = await Promise.all(
    rows.map(async (p) => {
      const { data: v } = await supabase
        .from("vitals")
        .select("recorded_at, heart_rate, resp_rate, spo2, systolic_bp, temperature, score, on_oxygen, consciousness")
        .eq("patient_id", p.id)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle<VitalsSnapshot>();
      return v;
    }),
  );

  const patients: HandoverPatient[] = rows.map((p) => ({
    id: p.id,
    display_name: p.display_name,
    bed: p.bed?.label ?? null,
  }));
  const inputPatients: HandoverInputPatient[] = rows.map((p, i) => ({
    id: p.id,
    bed: p.bed?.label ?? null,
    admitted_at: p.admitted_at,
    monitoring: p.monitoring,
    latest: latest[i] ?? null,
  }));

  return {
    since,
    until,
    alerts,
    patients,
    inputPatients,
    handover: buildHandover({ patients, alerts, scores, since, until }),
  };
}
