"use server";

import { buildHandoverInput, type HandoverDraft } from "@wardwatch/shared";
import { AiUnavailableError, draftHandover } from "@/lib/ai";
import { loadHandoverData } from "@/lib/handover-data";
import { loadSession } from "@/lib/session";

export type DraftResult =
  | { ok: true; draft: HandoverDraft; names: Record<string, string>; model: string; generatedAt: string }
  | { ok: false; error: string };

export async function draftHandoverNote(wardCode: string, hours: number): Promise<DraftResult> {
  const { supabase, api, ward } = await loadSession(wardCode);
  if (!ward) return { ok: false, error: "No ward selected." };

  const data = await loadHandoverData(supabase, api, ward, hours);
  if (data.patients.length === 0) return { ok: false, error: "No admitted patients on this ward." };

  const now = new Date();
  const input = buildHandoverInput({
    wardName: ward.name,
    handover: data.handover,
    patients: data.inputPatients,
    alerts: data.alerts,
    now,
  });

  try {
    const { draft, model } = await draftHandover(input);
    // Names are added back here, on our server; they were never sent to the model.
    const names = Object.fromEntries(data.patients.filter((p) => p.bed).map((p) => [p.bed!, p.display_name]));
    return { ok: true, draft, names, model, generatedAt: now.toISOString() };
  } catch (e) {
    if (e instanceof AiUnavailableError) return { ok: false, error: e.message };
    console.error("handover draft failed", e);
    return { ok: false, error: "Something went wrong drafting the handover. Try again." };
  }
}
