import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { createApi } from "./api";
import { vitalsInput } from "./schemas";

describe("setAlertStatus", () => {
  it("calls the RPC with validated input", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: "a" }, error: null });
    const api = createApi({ rpc } as unknown as SupabaseClient);
    const id = crypto.randomUUID();

    await api.setAlertStatus({ id, status: "acknowledged" });

    expect(rpc).toHaveBeenCalledWith("set_alert_status", { p_alert_id: id, p_status: "acknowledged" });
  });

  it("rejects reopening or bad ids before touching the database", async () => {
    const rpc = vi.fn();
    const api = createApi({ rpc } as unknown as SupabaseClient);

    await expect(api.setAlertStatus({ id: "not-a-uuid", status: "resolved" })).rejects.toThrow();
    await expect(
      api.setAlertStatus({ id: crypto.randomUUID(), status: "open" as "resolved" }),
    ).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("surfaces database errors", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: new Error("alert not found") });
    const api = createApi({ rpc } as unknown as SupabaseClient);
    await expect(api.setAlertStatus({ id: crypto.randomUUID(), status: "resolved" })).rejects.toThrow(
      "alert not found",
    );
  });
});

describe("vitalsInput", () => {
  const valid = {
    patient_id: crypto.randomUUID(),
    heart_rate: 80,
    resp_rate: 16,
    spo2: 97,
    systolic_bp: 120,
    temperature: 36.9,
  };

  it("accepts a normal reading and defaults the source", () => {
    expect(vitalsInput.parse(valid).source).toBe("simulator");
  });

  it.each([
    ["spo2", 101],
    ["heart_rate", 80.5],
    ["temperature", 50],
    ["resp_rate", -1],
  ])("rejects %s = %s", (field, value) => {
    expect(vitalsInput.safeParse({ ...valid, [field]: value }).success).toBe(false);
  });
});

describe("recordVitals", () => {
  const valid = {
    patient_id: crypto.randomUUID(),
    heart_rate: 88,
    resp_rate: 18,
    spo2: 96,
    systolic_bp: 120,
    temperature: 37.24,
    on_oxygen: false,
    consciousness: "alert" as const,
  };

  it("sends the observation to the RPC with temperature rounded to one decimal", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: 1, score: 0 }, error: null });
    await createApi({ rpc } as unknown as SupabaseClient).recordVitals(valid);
    expect(rpc).toHaveBeenCalledWith("record_vitals", {
      p_patient_id: valid.patient_id,
      p_heart_rate: 88,
      p_resp_rate: 18,
      p_spo2: 96,
      p_systolic_bp: 120,
      p_temperature: 37.2,
      p_on_oxygen: false,
      p_consciousness: "alert",
    });
  });

  it("rejects implausible values before touching the database", async () => {
    const rpc = vi.fn();
    const api = createApi({ rpc } as unknown as SupabaseClient);
    await expect(api.recordVitals({ ...valid, spo2: 140 })).rejects.toThrow();
    await expect(api.recordVitals({ ...valid, heart_rate: 72.5 })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("admitPatient", () => {
  const bed_id = crypto.randomUUID();

  it("normalises the MRN and defaults to spot checks", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: "p" }, error: null });
    await createApi({ rpc } as unknown as SupabaseClient).admitPatient({
      bed_id,
      display_name: "  B. Holm ",
      mrn: " mrn-3001 ",
    });
    expect(rpc).toHaveBeenCalledWith("admit_patient", {
      p_bed_id: bed_id,
      p_display_name: "B. Holm",
      p_mrn: "MRN-3001",
      p_monitoring: "spot",
    });
  });

  it("rejects a malformed MRN or missing name", async () => {
    const rpc = vi.fn();
    const api = createApi({ rpc } as unknown as SupabaseClient);
    await expect(api.admitPatient({ bed_id, display_name: "B. Holm", mrn: "x" })).rejects.toThrow();
    await expect(api.admitPatient({ bed_id, display_name: " ", mrn: "MRN-1" })).rejects.toThrow();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("surfaces conflicts from the database", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: new Error("Bed 2 is occupied") });
    await expect(
      createApi({ rpc } as unknown as SupabaseClient).admitPatient({ bed_id, display_name: "B. Holm", mrn: "MRN-3001" }),
    ).rejects.toThrow("Bed 2 is occupied");
  });
});

describe("movePatient and dischargePatient", () => {
  it("call their RPCs", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: "p" }, error: null });
    const api = createApi({ rpc } as unknown as SupabaseClient);
    const patient_id = crypto.randomUUID();
    const bed_id = crypto.randomUUID();
    await api.movePatient({ patient_id, bed_id });
    await api.dischargePatient(patient_id);
    expect(rpc).toHaveBeenNthCalledWith(1, "move_patient", { p_patient_id: patient_id, p_bed_id: bed_id });
    expect(rpc).toHaveBeenNthCalledWith(2, "discharge_patient", { p_patient_id: patient_id });
  });
});
