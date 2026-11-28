import Link from "next/link";
import { notFound } from "next/navigation";
import { TREND_RANGES, trendRange, type Alert, type Monitoring } from "@wardwatch/shared";
import { canManage, groupByWard, loadFreeBeds } from "@/lib/beds";
import { loadSession } from "@/lib/session";
import { AppHeader } from "../../app-header";
import { dischargePatientAction, movePatientAction } from "./actions";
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
  const manager = canManage(me.role);
  const freeBeds = manager && !patient.discharged_at ? await loadFreeBeds(supabase) : [];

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
      {patient.discharged_at && (
        <p className="mt-4 rounded-md bg-neutral-500/10 px-3 py-2 text-sm">
          Discharged{" "}
          {new Date(patient.discharged_at).toLocaleString("en-GB", {
            timeZone: "Europe/Copenhagen",
            dateStyle: "short",
            timeStyle: "short",
          })}
          . Showing their record read-only. Admit them again with MRN {patient.mrn} to reopen it.
        </p>
      )}

      <PatientTrends
        key={`${patient.id}-${range.hours}`}
        patientId={patient.id}
        active={!patient.discharged_at}
        monitoring={patient.monitoring}
        canChangeMonitoring={manager && !patient.discharged_at}
        hours={range.hours}
        bucketSeconds={range.bucketSeconds}
        initialSeries={series}
        initialLatest={latestRows?.[0] ?? null}
        initialAlerts={(alertRows ?? []) as Alert[]}
        serverNow={now.getTime()}
      />

      {manager && !patient.discharged_at && (
        <section className="mt-6 grid gap-4 md:grid-cols-2" aria-label="Manage patient">
          <form action={movePatientAction} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
            <h3 className="text-sm font-semibold">Move or transfer</h3>
            <p className="text-xs text-neutral-500">Another bed on this ward, or a bed on another ward.</p>
            <input type="hidden" name="patient_id" value={patient.id} />
            {freeBeds.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">No free beds.</p>
            ) : (
              <div className="mt-2 flex gap-2">
                <select
                  name="bed_id"
                  required
                  aria-label="New bed"
                  className="flex-1 rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 text-sm dark:border-neutral-700"
                >
                  {groupByWard(freeBeds).map(([wardName, list]) => (
                    <optgroup key={wardName} label={wardName}>
                      {list.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.label}
                          {b.ward.id !== patient.ward_id ? ` (${b.ward.name})` : ""}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700">
                  Move
                </button>
              </div>
            )}
          </form>

          <form action={dischargePatientAction} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
            <h3 className="text-sm font-semibold">Discharge</h3>
            <p className="text-xs text-neutral-500">
              Frees {patient.bed?.label ?? "the bed"} and closes any open alert. The record and history are kept.
            </p>
            <input type="hidden" name="patient_id" value={patient.id} />
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" name="confirm" required /> I confirm {patient.display_name} is leaving the ward
            </label>
            <button className="mt-2 rounded-md border border-red-500/60 px-3 py-1.5 text-sm text-red-700 dark:text-red-400">
              Discharge
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
