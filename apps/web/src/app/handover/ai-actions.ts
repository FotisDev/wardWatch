"use server";

import { buildHandoverInput, type HandoverDraft } from "@wardwatch/shared";
import { getI18n } from "@/i18n/server";
import { AiUnavailableError, draftHandover } from "@/lib/ai";
import { loadHandoverData } from "@/lib/handover-data";
import { loadSession } from "@/lib/session";

export type DraftResult =
  | { ok: true; draft: HandoverDraft; names: Record<string, string>; model: string; generatedAt: string }
  | { ok: false; error: string };

export async function draftHandoverNote(wardCode: string, hours: number): Promise<DraftResult> {
  const { supabase, api, ward } = await loadSession(wardCode);
  const { locale, t } = await getI18n();
  if (!ward) return { ok: false, error: t.ai.errors.noWard };

  const data = await loadHandoverData(supabase, api, ward, hours);
  if (data.patients.length === 0) return { ok: false, error: t.handover.noPatients };

  const now = new Date();
  const input = buildHandoverInput({
    wardName: ward.name,
    handover: data.handover,
    patients: data.inputPatients,
    alerts: data.alerts,
    now,
  });

  try {
    const { draft, model } = await draftHandover(input, locale);
    // Names are added back here, on our server; they were never sent to the model.
    const names = Object.fromEntries(data.patients.filter((p) => p.bed).map((p) => [p.bed!, p.display_name]));
    return { ok: true, draft, names, model, generatedAt: now.toISOString() };
  } catch (e) {
    if (e instanceof AiUnavailableError) return { ok: false, error: t.ai.errors[e.code] };
    console.error("handover draft failed", e);
    return { ok: false, error: t.ai.errors.generic };
  }
}
