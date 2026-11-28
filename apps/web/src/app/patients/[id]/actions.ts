"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createApi } from "@wardwatch/shared";
import { getI18n } from "@/i18n/server";
import { errorMessage } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";

export async function setMonitoring(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const monitoring = formData.get("monitoring");
  const hours = String(formData.get("hours") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || (monitoring !== "continuous" && monitoring !== "spot")) {
    throw new Error("Invalid request");
  }

  const supabase = await createClient();
  // RLS lets only charge nurses and admins update patients; for anyone else the update matches no rows.
  const { data, error } = await supabase.from("patients").update({ monitoring }).eq("id", id).select("id");

  const params = new URLSearchParams();
  if (/^\d+$/.test(hours)) params.set("hours", hours);
  if (error || !data?.length) {
    params.set("error", error?.message ?? (await getI18n()).t.errors.onlyManagers);
  }

  revalidatePath(`/patients/${id}`);
  revalidatePath("/");
  redirect(`/patients/${id}${params.size ? `?${params}` : ""}`);
}

export async function movePatientAction(formData: FormData) {
  const patient_id = String(formData.get("patient_id") ?? "");
  const bed_id = String(formData.get("bed_id") ?? "");
  let error: string | null = null;
  try {
    await createApi(await createClient()).movePatient({ patient_id, bed_id });
  } catch (e) {
    error = errorMessage(e);
  }
  revalidatePath("/");
  redirect(`/patients/${patient_id}${error ? `?${new URLSearchParams({ error })}` : ""}`);
}

export async function dischargePatientAction(formData: FormData) {
  const patient_id = String(formData.get("patient_id") ?? "");
  if (formData.get("confirm") !== "on") {
    const { t } = await getI18n();
    redirect(`/patients/${patient_id}?${new URLSearchParams({ error: t.errors.confirmDischarge })}`);
  }
  let wardCode: string | null = null;
  try {
    const supabase = await createClient();
    const p = await createApi(supabase).dischargePatient(patient_id);
    const { data } = await supabase.from("wards").select("code").eq("id", p.ward_id).maybeSingle();
    wardCode = data?.code ?? null;
  } catch (e) {
    redirect(`/patients/${patient_id}?${new URLSearchParams({ error: errorMessage(e) })}`);
  }
  revalidatePath("/");
  redirect(wardCode ? `/?ward=${wardCode}` : "/");
}
