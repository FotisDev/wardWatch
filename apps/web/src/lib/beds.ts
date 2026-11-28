import type { SupabaseClient } from "@supabase/supabase-js";

export type FreeBed = { id: string; label: string; ward: { id: string; code: string; name: string } };

const byLabel = (a: { label: string }, b: { label: string }) =>
  a.label.localeCompare(b.label, undefined, { numeric: true });

/** Empty beds on the wards the caller can see (RLS decides which), ordered by ward then bed. */
export async function loadFreeBeds(supabase: SupabaseClient): Promise<FreeBed[]> {
  const [{ data: beds }, { data: occupied }] = await Promise.all([
    supabase.from("beds").select("id, label, ward:wards(id, code, name)"),
    supabase.from("patients").select("bed_id").is("discharged_at", null).not("bed_id", "is", null),
  ]);
  const taken = new Set((occupied ?? []).map((p) => p.bed_id as string));
  return ((beds ?? []) as unknown as FreeBed[])
    .filter((b) => !taken.has(b.id))
    .sort((a, b) => a.ward.name.localeCompare(b.ward.name) || byLabel(a, b));
}

/** [ward name, beds] pairs in the order the beds arrive. */
export function groupByWard(beds: FreeBed[]): [string, FreeBed[]][] {
  const groups = new Map<string, FreeBed[]>();
  for (const b of beds) groups.set(b.ward.name, [...(groups.get(b.ward.name) ?? []), b]);
  return [...groups];
}

export function canManage(role: string) {
  return role === "charge_nurse" || role === "admin";
}
