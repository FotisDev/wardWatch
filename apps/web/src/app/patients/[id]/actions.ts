"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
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
    params.set("error", error?.message ?? "Only charge nurses and admins can change monitoring.");
  }

  revalidatePath(`/patients/${id}`);
  revalidatePath("/");
  redirect(`/patients/${id}${params.size ? `?${params}` : ""}`);
}
