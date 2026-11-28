"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createApi } from "@wardwatch/shared";
import { createClient } from "@/lib/supabase/server";
import { errorMessage } from "@/lib/errors";

export async function admit(formData: FormData) {
  const input = {
    bed_id: String(formData.get("bed_id") ?? ""),
    display_name: String(formData.get("display_name") ?? ""),
    mrn: String(formData.get("mrn") ?? ""),
    monitoring: formData.get("monitoring") === "continuous" ? ("continuous" as const) : ("spot" as const),
  };

  let id: string;
  try {
    ({ id } = await createApi(await createClient()).admitPatient(input));
  } catch (e) {
    const back = new URLSearchParams({
      bed: input.bed_id,
      name: input.display_name,
      mrn: input.mrn,
      error: errorMessage(e),
    });
    redirect(`/patients/new?${back}`);
  }
  revalidatePath("/");
  redirect(`/patients/${id}`);
}
