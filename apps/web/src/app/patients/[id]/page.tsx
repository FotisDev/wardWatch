import Link from "next/link";
import { notFound } from "next/navigation";
import { TREND_RANGES, trendRange, type Alert, type Monitoring } from "@wardwatch/shared";
import { loadSession } from "@/lib/session";
import { AppHeader } from "../../app-header";
import { PatientTrends } from "./patient-trends";

export default async function PatientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ hours?: string; error?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const range = trendRange(query.hours);
  const { supabase, api, me, wards } = await loadSession();

  const { data: patient } = await supabase
    .from("patients")
    .select("id, display_name, mrn, monitoring, admitted_at, discharged_at, ward_id, bed:beds(label)")
    .eq("id", id)
    .maybeSingle<{
      id: string;
      display_name: string;
      mrn: string;
      monitoring: Monitoring;
      admitted_at: string;
      discharged_at: string | null;
      ward_id: string;
      bed: { label: string } | null;
    }>();
  // RLS hides patients on other wards, so "not visible" and "does not exist" look the same here.
  if (!patient) notFound();

  const ward = wards.find((w) => w.id === patient.ward_id) ?? null;
  const now = new Date();
  const since = new Date(now.getTime() - range.hours * 3_600_000);

  const [series, { data: alertRows }, { data: latestRows }] = await Promise.all([
    api.vitalsSeries(patient.id, since, range.bucketSeconds),
    supabase
      .from("alerts")
      .select("*")
      .eq("patient_id", patient.id)
      .or(`created_at.gte.${since.toISOString()},status.neq.resolved`)
      .order("created_at", { ascending: false }),
    supabase
      .from("vitals")
      .select("recorded_at, heart_rate, resp_rate, spo2, systolic_bp, temperature, score, on_oxygen, consciousness, source")
      .eq("patient_id", patient.id)
      .order("recorded_at", { ascending: false })
      .limit(1),
  ]);

  const boardHref = ward ? `/?ward=${ward.code}` : "/";

  return (
    <main className="mx-auto max-w-7xl p-6">
      <AppHeader me={me} wards={wards} ward={ward} path="/patients" />

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href={boardHref} className="text-sm text-neutral-500 hover:text-foreground">
            ← Board
          </Link>
          <p className="mt-2 text-xs uppercase tracking-wide text-neutral-500">
            {[ward?.name, patient.bed?.label ?? "No bed"].filter(Boolean).join(" · ")}
          </p>
          <h2 className="text-2xl font-bold">{patient.display_name}</h2>
          <p className="text-sm text-neutral-500">
            {patient.mrn} · admitted{" "}
            {new Date(patient.admitted_at).toLocaleDateString("en-GB", { timeZone: "Europe/Copenhagen" })}
            {patient.discharged_at && " · discharged"}
          </p>
        </div>
        <nav className="flex gap-2" aria-label="Time range">
          {TREND_RANGES.map((r) => (
            <Link
              key={r.hours}
              href={`/patients/${patient.id}?hours=${r.hours}`}
              aria-current={r.hours === range.hours ? "page" : undefined}
              className={`rounded-md px-3 py-1.5 text-sm ${
                r.hours === range.hours
                  ? "bg-neutral-900 text-white dark:bg-white dark:text-black"
                  : "border border-neutral-300 dark:border-neutral-700"
              }`}
            >
              Last {r.hours}h
            </Link>
          ))}
        </nav>
      </div>

      {query.error && (
        <p className="mt-4 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">{query.error}</p>
      )}

      <PatientTrends
        key={`${patient.id}-${range.hours}`}
        patientId={patient.id}
        monitoring={patient.monitoring}
        canChangeMonitoring={me.role === "charge_nurse" || me.role === "admin"}
        hours={range.hours}
        bucketSeconds={range.bucketSeconds}
        initialSeries={series}
        initialLatest={latestRows?.[0] ?? null}
        initialAlerts={(alertRows ?? []) as Alert[]}
        serverNow={now.getTime()}
      />
    </main>
  );
}
