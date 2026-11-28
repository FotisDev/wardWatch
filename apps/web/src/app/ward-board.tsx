"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  createApi,
  describePlan,
  escalationState,
  observationPlan,
  type Alert,
  type AlertSeverity,
  type Monitoring,
  type ObservationStatus,
  bedLabel,
  ESCALATION_TARGET_LABEL,
  SEVERITY_LABEL,
} from "@wardwatch/shared";
import { useI18n } from "@/i18n/client";
import { wardName } from "@/i18n/dictionary";
import { createClient } from "@/lib/supabase/client";

export type Patient = {
  id: string;
  display_name: string;
  mrn: string;
  monitoring: Monitoring;
  bed: { label: string } | null;
};

const planText: Record<ObservationStatus, string> = {
  ok: "text-neutral-500",
  "due-soon": "font-medium text-amber-600 dark:text-amber-400",
  overdue: "font-medium text-red-600 dark:text-red-400",
  none: "font-medium text-red-600 dark:text-red-400",
};
const planIcon: Record<ObservationStatus, string> = { ok: "◷", "due-soon": "◷", overdue: "⚠", none: "⚠" };
export type Reading = {
  patient_id: string;
  recorded_at: string;
  heart_rate: number;
  resp_rate: number;
  spo2: number;
  systolic_bp: number;
  temperature: number;
  score: number | null;
};

const severityRank: Record<AlertSeverity, number> = { low: 0, medium: 1, high: 2, critical: 3 };
const severityStyle: Record<AlertSeverity, { card: string; badge: string }> = {
  low: { card: "border-sky-500/60", badge: "bg-sky-500/15 text-sky-700 dark:text-sky-300" },
  medium: { card: "border-yellow-500/70", badge: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-300" },
  high: { card: "border-orange-500 bg-orange-500/5", badge: "bg-orange-500/15 text-orange-700 dark:text-orange-300" },
  critical: { card: "border-red-500 bg-red-500/10", badge: "bg-red-500/20 text-red-700 dark:text-red-300" },
};
const STALE_MS = 30_000;

const secondsSince = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));

export function WardBoard({
  ward,
  patients,
  emptyBeds,
  canManage,
  initialReadings,
  initialAlerts,
}: {
  ward: { id: string; code: string; name: string };
  patients: Patient[];
  emptyBeds: { id: string; label: string }[];
  canManage: boolean;
  initialReadings: Record<string, Reading>;
  initialAlerts: Alert[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const { locale, t, fmt } = useI18n();
  const ago = (iso: string, now: number) => t.board.ago(secondsSince(iso, now));
  const [readings, setReadings] = useState(initialReadings);
  const [alerts, setAlerts] = useState<Alert[]>(initialAlerts);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const ids = new Set(patients.map((p) => p.id));
    const channel = supabase
      .channel(`ward-${ward.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "vitals" }, ({ new: r }) => {
        const reading = r as Reading;
        if (ids.has(reading.patient_id)) setReadings((prev) => ({ ...prev, [reading.patient_id]: reading }));
      })
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "alerts", filter: `ward_id=eq.${ward.id}` },
        ({ new: a }) => {
          const alert = a as Alert;
          if (!alert?.id) return;
          setAlerts((prev) => {
            const rest = prev.filter((x) => x.id !== alert.id);
            return alert.status === "resolved" ? rest : [alert, ...rest];
          });
        },
      )
      // Someone was admitted, moved or discharged: reload the bed list from the server.
      .on("postgres_changes", { event: "*", schema: "public", table: "patients" }, () => router.refresh());

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      channel.subscribe((status) => setLive(status === "SUBSCRIBED"));
    });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, ward.id, patients, router]);

  const alertByPatient = new Map(alerts.map((a) => [a.patient_id, a]));
  const patientById = new Map(patients.map((p) => [p.id, p]));
  const sortedAlerts = [...alerts].sort(
    (a, b) => severityRank[b.severity] - severityRank[a.severity] || b.created_at.localeCompare(a.created_at),
  );
  // Every bed on the ward in order, occupied or not.
  const slots = [
    ...patients.map((p) => ({ key: p.id, label: p.bed?.label ?? "~", patient: p })),
    ...emptyBeds.map((b) => ({ key: b.id, label: b.label, patient: null })),
  ].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true }));
  const plans = new Map(
    patients
      .filter((p) => p.monitoring === "spot")
      .map((p) => [p.id, observationPlan(readings[p.id] ?? null, new Date(now))]),
  );
  const overdueCount = [...plans.values()].filter((p) => p.status === "overdue" || p.status === "none").length;

  async function setStatus(id: string, status: "acknowledged" | "resolved") {
    setBusy(id);
    setError(null);
    try {
      const updated = (await createApi(supabase).setAlertStatus({ id, status })) as Alert;
      setAlerts((prev) =>
        status === "resolved" ? prev.filter((a) => a.id !== id) : prev.map((a) => (a.id === id ? updated : a)),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_22rem]">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {wardName(t, ward)}
            {overdueCount > 0 && (
              <span
                suppressHydrationWarning
                className="rounded bg-red-500/15 px-1.5 py-0.5 text-xs font-medium text-red-700 dark:text-red-300"
              >
                ⚠ {t.board.obsOverdue(overdueCount)}
              </span>
            )}
          </h2>
          <span className="flex items-center gap-2 text-xs text-neutral-500">
            <span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-neutral-400"}`} />
            {live ? t.board.live : t.board.connecting}
          </span>
        </div>

        {slots.length === 0 && <p className="text-sm text-neutral-500">{t.board.noBeds}</p>}

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {slots.map(({ key, label, patient: p }) => {
            if (!p) {
              return (
                <div
                  key={key}
                  className="flex min-h-36 flex-col justify-between rounded-lg border border-dashed border-neutral-300 p-4 dark:border-neutral-700"
                >
                  <div>
                    <p className="text-xs uppercase tracking-wide text-neutral-500">{bedLabel(label, locale)}</p>
                    <p className="text-sm text-neutral-500">{t.board.empty}</p>
                  </div>
                  {canManage && (
                    <Link
                      href={`/patients/new?ward=${ward.code}&bed=${key}`}
                      className="self-start rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700"
                    >
                      {t.board.admit}
                    </Link>
                  )}
                </div>
              );
            }
            const r = readings[p.id];
            const alert = alertByPatient.get(p.id);
            const plan = plans.get(p.id);
            const stale = !plan && (!r || now - new Date(r.recorded_at).getTime() > STALE_MS);
            const late = plan && (plan.status === "overdue" || plan.status === "none");
            return (
              <Link
                key={p.id}
                href={`/patients/${p.id}`}
                aria-label={`${bedLabel(p.bed?.label, locale)}, ${p.display_name}: ${t.board.openTrends}`}
                className={`block rounded-lg border p-4 transition-colors hover:bg-neutral-500/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 ${
                  alert
                    ? severityStyle[alert.severity].card
                    : late
                      ? "border-amber-500/70"
                      : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs uppercase tracking-wide text-neutral-500">{bedLabel(p.bed?.label, locale)}</p>
                    <p className="font-medium">{p.display_name}</p>
                    <p className="text-xs text-neutral-500">
                      {p.mrn} · {p.monitoring === "spot" ? t.board.spot : t.board.monitor}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-3xl font-bold tabular-nums">{r?.score ?? "–"}</p>
                    <p className="text-[10px] uppercase text-neutral-500">{t.board.ews}</p>
                  </div>
                </div>

                {r ? (
                  <dl className="mt-3 grid grid-cols-5 gap-1 text-center text-sm tabular-nums">
                    {[
                      [t.vitals.heart_rate.short, r.heart_rate],
                      [t.vitals.resp_rate.short, r.resp_rate],
                      [t.vitals.spo2.short, `${r.spo2}%`],
                      [t.vitals.systolic_bp.short, r.systolic_bp],
                      [t.vitals.temperature.short, fmt.number(Number(r.temperature), 1)],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt className="text-[10px] uppercase text-neutral-500">{label}</dt>
                        <dd className="font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-neutral-500">{t.board.noReadings}</p>
                )}

                <div className="mt-3 flex items-center justify-between text-xs">
                  {plan ? (
                    <span suppressHydrationWarning className={planText[plan.status]}>
                      {planIcon[plan.status]} {describePlan(plan, locale)}
                    </span>
                  ) : (
                    <span suppressHydrationWarning className={stale ? "text-amber-600 dark:text-amber-400" : "text-neutral-500"}>
                      {r ? ago(r.recorded_at, now) : "—"}
                      {r && stale && ` · ${t.board.stale}`}
                    </span>
                  )}
                  {alert && (
                    <span className={`rounded px-1.5 py-0.5 font-medium ${severityStyle[alert.severity].badge}`}>
                      {SEVERITY_LABEL[locale][alert.severity]}
                      {alert.status === "acknowledged" && ` · ${t.board.ack}`}
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <aside>
        <h2 className="mb-3 text-lg font-semibold">
          {t.board.activeAlerts} <span className="text-neutral-500">({alerts.length})</span>
        </h2>
        {error && <p className="mb-3 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600">{error}</p>}
        {sortedAlerts.length === 0 && <p className="text-sm text-neutral-500">{t.board.noAlerts}</p>}
        <ul className="space-y-2">
          {sortedAlerts.map((a) => {
            const p = patientById.get(a.patient_id);
            return (
              <li key={a.id} className={`rounded-lg border p-3 ${severityStyle[a.severity].card}`}>
                <div className="flex items-center justify-between">
                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${severityStyle[a.severity].badge}`}>
                    {SEVERITY_LABEL[locale][a.severity]}
                  </span>
                  <span className="text-xs text-neutral-500">{ago(a.created_at, now)}</span>
                </div>
                <p className="mt-2 text-sm font-medium">
                  {p ? bedLabel(p.bed?.label, locale) : "?"} · {p?.display_name ?? t.board.unknownPatient}
                </p>
                <p className="text-sm text-neutral-500">
                  {t.board.alertMessage(a.score, SEVERITY_LABEL[locale][a.severity], a.message.startsWith("Escalated"))}
                </p>
                <EscalationLine alert={a} now={now} />
                <div className="mt-3 flex gap-2">
                  {a.status === "open" ? (
                    <button
                      disabled={busy === a.id}
                      onClick={() => setStatus(a.id, "acknowledged")}
                      className="flex-1 rounded-md bg-neutral-900 px-2 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
                    >
                      {t.board.acknowledge}
                    </button>
                  ) : (
                    <span className="flex-1 py-1.5 text-xs text-neutral-500">
                      {t.board.acknowledged} {a.acknowledged_at && ago(a.acknowledged_at, now)}
                    </span>
                  )}
                  <button
                    disabled={busy === a.id}
                    onClick={() => setStatus(a.id, "resolved")}
                    className="flex-1 rounded-md border border-neutral-300 px-2 py-1.5 text-xs font-medium disabled:opacity-50 dark:border-neutral-700"
                  >
                    {t.board.resolve}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}

/** Shows who an unacknowledged alert has been escalated to, and the countdown to the next step. */
export function EscalationLine({ alert, now }: { alert: Alert; now: number }) {
  const { locale, t } = useI18n();
  const e = escalationState(alert, new Date(now));
  const target = (level: number) => ESCALATION_TARGET_LABEL[locale][level >= 2 ? 2 : 1];
  if (!e.escalatedTo && e.minutesLeft == null) return null;
  return (
    <div suppressHydrationWarning className="mt-1 space-y-0.5 text-xs">
      {e.escalatedTo && (
        <p className={alert.status === "open" ? "font-medium text-red-700 dark:text-red-300" : "text-neutral-500"}>
          ⚠{" "}
          {alert.status === "open"
            ? t.board.escalatedTo(target(e.level))
            : t.board.wasEscalatedTo(target(e.level))}
        </p>
      )}
      {e.minutesLeft != null && (
        <p className={e.minutesLeft <= 1 ? "font-medium text-amber-700 dark:text-amber-300" : "text-neutral-500"}>
          {e.minutesLeft > 0
            ? `◷ ${t.board.ackWithin(e.minutesLeft, target(e.level + 1))}`
            : `◷ ${t.board.escalatingTo(target(e.level + 1))}`}
        </p>
      )}
    </div>
  );
}
