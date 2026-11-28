import { redirect } from "next/navigation";
import { canManage } from "@/lib/beds";
import { loadSession } from "@/lib/session";
import { AppHeader, NoWard } from "./app-header";
import { WardBoard, type Patient, type Reading } from "./ward-board";

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ ward?: string; code?: string }>;
}) {
  const { ward: wardCode, code } = await searchParams;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);

  const { supabase, api, me, wards, ward } = await loadSession(wardCode);
  const header = <AppHeader me={me} wards={wards} ward={ward} path="/" />;

  if (!ward) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        {header}
        <NoWard userId={me.id} />
      </main>
    );
  }

  const { data: patientRows } = await supabase
    .from("patients")
    .select("id, display_name, mrn, monitoring, bed:beds(label)")
    .eq("ward_id", ward.id)
    .is("discharged_at", null);
  const patients = (patientRows ?? []) as unknown as Patient[];

  // One query per patient: spot-check patients' last reading can be hours older than everyone else's,
  // so a single "latest N rows" query would miss it.
  const latest: Record<string, Reading> = {};
  const rows = await Promise.all(
    patients.map((p) =>
      supabase
        .from("vitals")
        .select("patient_id, recorded_at, heart_rate, resp_rate, spo2, systolic_bp, temperature, score")
        .eq("patient_id", p.id)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle<Reading>(),
    ),
  );
  for (const { data } of rows) if (data) latest[data.patient_id] = data;

  const [alerts, { data: bedRows }] = await Promise.all([
    api.openAlerts(ward.id),
    supabase.from("beds").select("id, label").eq("ward_id", ward.id),
  ]);
  const occupied = new Set(patients.map((p) => p.bed?.label));
  const emptyBeds = (bedRows ?? []).filter((b) => !occupied.has(b.label));

  return (
    <main className="mx-auto max-w-7xl p-6">
      {header}
      <WardBoard
        key={ward.id}
        ward={ward}
        patients={patients}
        emptyBeds={emptyBeds}
        canManage={canManage(me.role)}
        initialReadings={latest}
        initialAlerts={alerts}
      />
    </main>
  );
}
