import type { SupabaseClient } from "@supabase/supabase-js";
import type { AuditEntry } from "./audit";
import type { ScoreSummary } from "./handover";
import type { SeriesPoint } from "./trends";
import {
  admitPatient,
  movePatient,
  type AdmitPatient,
  type MovePatient,
  manualVitals,
  registerDevice,
  updateAlertStatus,
  type Alert,
  type ManualVitals,
  type RegisterDevice,
  type UpdateAlertStatus,
} from "./schemas";

export function createApi(supabase: SupabaseClient) {
  return {
    async me() {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, role, ward_id")
        .eq("id", auth.user.id)
        .single();
      if (error) throw error;
      return data;
    },

    async openAlerts(wardId?: string) {
      let q = supabase
        .from("alerts")
        .select("*, patient:patients(id, display_name, bed:beds(label))")
        .neq("status", "resolved")
        .order("created_at", { ascending: false });
      if (wardId) q = q.eq("ward_id", wardId);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },

    async setAlertStatus(input: UpdateAlertStatus) {
      const { id, status } = updateAlertStatus.parse(input);
      const { data, error } = await supabase.rpc("set_alert_status", {
        p_alert_id: id,
        p_status: status,
      });
      if (error) throw error;
      return data;
    },

    async alertsForShift(wardId: string, since: Date) {
      const { data, error } = await supabase
        .from("alerts")
        .select("*")
        .eq("ward_id", wardId)
        .or(`created_at.gte.${since.toISOString()},status.neq.resolved`)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data as Alert[];
    },

    async scoreSummary(wardId: string, since: Date) {
      const { data, error } = await supabase.rpc("patient_score_summary", {
        p_ward_id: wardId,
        p_since: since.toISOString(),
      });
      if (error) throw error;
      return data as ScoreSummary[];
    },

    /** Admits a patient to a free bed, or readmits a discharged patient with the same MRN. */
    async admitPatient(input: AdmitPatient) {
      const v = admitPatient.parse(input);
      const { data, error } = await supabase.rpc("admit_patient", {
        p_bed_id: v.bed_id,
        p_display_name: v.display_name,
        p_mrn: v.mrn,
        p_monitoring: v.monitoring,
      });
      if (error) throw error;
      return data as { id: string };
    },

    /** Moves a patient to a free bed, on this ward or another. */
    async movePatient(input: MovePatient) {
      const v = movePatient.parse(input);
      const { data, error } = await supabase.rpc("move_patient", { p_patient_id: v.patient_id, p_bed_id: v.bed_id });
      if (error) throw error;
      return data as { id: string; ward_id: string };
    },

    /** Discharges a patient: frees the bed and closes any open alert. */
    async dischargePatient(patientId: string) {
      const { data, error } = await supabase.rpc("discharge_patient", { p_patient_id: patientId });
      if (error) throw error;
      return data as { id: string; ward_id: string };
    },

    /** Records a nurse's observation. The database scores it, raises any alert and audits who entered it. */
    async recordVitals(input: ManualVitals) {
      const v = manualVitals.parse(input);
      const { data, error } = await supabase.rpc("record_vitals", {
        p_patient_id: v.patient_id,
        p_heart_rate: v.heart_rate,
        p_resp_rate: v.resp_rate,
        p_spo2: v.spo2,
        p_systolic_bp: v.systolic_bp,
        p_temperature: Math.round(v.temperature * 10) / 10,
        p_on_oxygen: v.on_oxygen,
        p_consciousness: v.consciousness,
      });
      if (error) throw error;
      return data as { id: number; score: number; recorded_at: string };
    },

    async vitalsSeries(patientId: string, since: Date, bucketSeconds: number) {
      const { data, error } = await supabase.rpc("vitals_series", {
        p_patient_id: patientId,
        p_since: since.toISOString(),
        p_bucket_seconds: bucketSeconds,
      });
      if (error) throw error;
      // Postgres numerics can arrive as strings; the charts need numbers.
      return ((data ?? []) as SeriesPoint[]).map((p) => ({
        ...p,
        heart_rate: Number(p.heart_rate),
        resp_rate: Number(p.resp_rate),
        spo2: Number(p.spo2),
        systolic_bp: Number(p.systolic_bp),
        temperature: Number(p.temperature),
      }));
    },

    async auditLog(wardId: string, limit = 100) {
      const { data, error } = await supabase
        .from("audit_log")
        .select("*")
        .eq("ward_id", wardId)
        .order("at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data as AuditEntry[];
    },

    async registerDevice(input: RegisterDevice) {
      const body = registerDevice.parse(input);
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) throw new Error("Not signed in");
      const { error } = await supabase
        .from("device_tokens")
        .upsert({ ...body, user_id: auth.user.id }, { onConflict: "user_id,token" });
      if (error) throw error;
    },

    async unregisterDevice(token: string) {
      const { error } = await supabase.from("device_tokens").delete().eq("token", token);
      if (error) throw error;
    },
  };
}

export type WardWatchApi = ReturnType<typeof createApi>;
