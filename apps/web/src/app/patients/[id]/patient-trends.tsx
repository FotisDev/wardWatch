"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addReading,
  axisDomain,
  describePlan,
  observationPlan,
  trimSeries,
  VITAL_SPECS,
  type Alert,
  type AlertSeverity,
  type Monitoring,
  type ObservationStatus,
  type RawReading,
  type SeriesPoint,
  frequencyLabel,
  SEVERITY_LABEL,
  STATUS_LABEL,
} from "@wardwatch/shared";
import { useI18n } from "@/i18n/client";
import { createClient } from "@/lib/supabase/client";
import { setMonitoring } from "./actions";
import { RecordVitals } from "./record-vitals";
import { EscalationLine } from "../../ward-board";

const planText: Record<ObservationStatus, string> = {
  ok: "text-neutral-500",
  "due-soon": "font-medium text-amber-600 dark:text-amber-400",
  overdue: "font-medium text-red-600 dark:text-red-400",
  none: "font-medium text-red-600 dark:text-red-400",
};

const TICK_MINUTES: Record<number, number> = { 1: 10, 6: 60, 24: 240 };
const severityText: Record<AlertSeverity, string> = {
  low: "text-sky-600 dark:text-sky-400",
  medium: "text-yellow-600 dark:text-yellow-400",
  high: "text-orange-600 dark:text-orange-400",
  critical: "text-red-600 dark:text-red-400",
};
const severityBadge: Record<AlertSeverity, string> = {
  low: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  medium: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-300",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  critical: "bg-red-500/20 text-red-700 dark:text-red-300",
};

const secondsSince = (iso: string, now: number) => Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));

export function PatientTrends({
  patientId,
  active,
  monitoring,
  canChangeMonitoring,
  hours,
  bucketSeconds,
  initialSeries,
  initialLatest,
  initialAlerts,
  serverNow,
}: {
  patientId: string;
  /** False once discharged: the record is read-only. */
  active: boolean;
  monitoring: Monitoring;
  canChangeMonitoring: boolean;
  hours: number;
  bucketSeconds: number;
  initialSeries: SeriesPoint[];
  initialLatest: RawReading | null;
  initialAlerts: Alert[];
  /** The server's clock at render time, so the first client render draws the same axis. */
  serverNow: number;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { locale, t, fmt } = useI18n();
  const ago = (iso: string, at: number) => t.board.ago(secondsSince(iso, at));
  const sev = (s: AlertSeverity) => SEVERITY_LABEL[locale][s];
  const [series, setSeries] = useState(initialSeries);
  const [latest, setLatest] = useState(initialLatest);
  const [alerts, setAlerts] = useState(initialAlerts);
  const [live, setLive] = useState(false);
  const [now, setNow] = useState(serverNow);
  const [hoverT, setHoverT] = useState<number | null>(null);

  const windowMs = hours * 3_600_000;

  useEffect(() => {
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      setSeries((prev) => trimSeries(prev, new Date(n - windowMs)));
    }, 5000);
    return () => clearInterval(t);
  }, [windowMs]);

  useEffect(() => {
    const channel = supabase
      .channel(`patient-${patientId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "vitals", filter: `patient_id=eq.${patientId}` },
        ({ new: r }) => {
          const reading = r as RawReading;
          setLatest(reading);
          setSeries((prev) => addReading(prev, reading, bucketSeconds));
        },
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "alerts", filter: `patient_id=eq.${patientId}` },
        ({ new: a }) => {
          const alert = a as Alert;
          if (!alert?.id) return;
          setAlerts((prev) => [alert, ...prev.filter((x) => x.id !== alert.id)]);
        },
      );

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) supabase.realtime.setAuth(data.session.access_token);
      channel.subscribe((status) => setLive(status === "SUBSCRIBED"));
    });
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, patientId, bucketSeconds]);

  const xDomain: [number, number] = [now - windowMs, now];
  const tickStep = (TICK_MINUTES[hours] ?? 60) * 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(xDomain[0] / tickStep) * tickStep; t <= xDomain[1]; t += tickStep) ticks.push(t);

  const times = series.map((p) => new Date(p.bucket).getTime());
  const bucketMs = bucketSeconds * 1000;
  const hovered = hoverT == null ? null : series[times.indexOf(hoverT)] ?? null;
  const showSeconds = hours === 1;

  const markers = alerts
    .map((a) => ({ t: new Date(a.created_at).getTime(), severity: a.severity, label: `${sev(a.severity)} · EWS ${a.score}` }))
    .filter((m) => m.t >= xDomain[0]);

  const shared = { xDomain, ticks, times, bucketMs, hoverT, onHover: setHoverT, showSeconds };
  const scores = series.map((p) => p.score ?? 0);
  const activeAlert = alerts.find((a) => a.status !== "resolved");

  return (
    <div className="mt-6 space-y-6">
      <section className="grid grid-cols-3 gap-3 sm:grid-cols-6" aria-label={t.patient.latestReading}>
        <Tile label={t.board.ews} value={latest?.score ?? "–"} emphasis />
        {VITAL_SPECS.map((s) => (
          <Tile
            key={s.key}
            label={t.vitals[s.key].label}
            value={latest ? fmt.number(Number(latest[s.key]), s.decimals) : "–"}
            unit={t.vitals[s.key].unit}
            out={latest ? !inRange(Number(latest[s.key]), s.normal) : false}
          />
        ))}
      </section>
      <p className="-mt-3 flex items-center gap-2 text-xs text-neutral-500">
        <span className={`h-2 w-2 rounded-full ${live ? "bg-emerald-500" : "bg-neutral-400"}`} />
        {live ? t.board.live : t.board.connecting}
        <span suppressHydrationWarning>
          {latest
            ? ` · ${t.patient.lastReading(ago(latest.recorded_at, now))}${latest.source === "manual" ? ` ${t.patient.manual}` : ""}`
            : ` · ${t.patient.noReadingsYet}`}
        </span>
        {latest?.on_oxygen && (
          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-medium text-sky-700 dark:text-sky-300">{t.patient.onOxygen}</span>
        )}
        {latest?.consciousness && latest.consciousness !== "alert" && (
          <span className="rounded bg-red-500/15 px-1.5 py-0.5 font-medium text-red-700 dark:text-red-300">
            {t.patient.acvpu(t.consciousness[latest.consciousness].replace(/^. · /, ""))}
          </span>
        )}
        {activeAlert && (
          <span className={`ml-2 rounded px-1.5 py-0.5 font-medium ${severityBadge[activeAlert.severity]}`}>
            {t.patient.alertBadge(sev(activeAlert.severity), activeAlert.status === "acknowledged")}
          </span>
        )}
      </p>

      {active && (
        <>
          <ObservationPanel
            patientId={patientId}
            monitoring={monitoring}
            canChange={canChangeMonitoring}
            hours={hours}
            latest={latest}
            now={now}
          />
          <RecordVitals patientId={patientId} defaultOpen={monitoring === "spot"} />
        </>
      )}

      {series.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 p-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
          {t.patient.noReadingsWindow(hours)}{" "}
          {!active ? t.patient.tryLonger : monitoring === "spot" ? t.patient.recordToStart : t.patient.startSimulator}
        </p>
      ) : (
        <>
          <TrendChart
            {...shared}
            title={t.trends.ews}
            agg={t.trends.worst}
            unit=""
            decimals={0}
            values={scores}
            domain={[0, Math.max(10, ...scores)]}
            band={[0, 4]}
            bandLabel={t.trends.lowRisk}
            thresholds={[
              { value: 5, label: t.trends.high },
              { value: 7, label: t.trends.critical },
            ]}
            markers={markers}
            height={160}
            hoveredValue={hovered?.score ?? null}
          />
          <div className="grid gap-4 md:grid-cols-2">
            {VITAL_SPECS.map((s) => {
              const values = series.map((p) => Number(p[s.key]));
              return (
                <TrendChart
                  key={s.key}
                  {...shared}
                  title={t.vitals[s.key].label}
                  agg={t.trends.avg}
                  unit={t.vitals[s.key].unit}
                  decimals={s.decimals}
                  values={values}
                  domain={axisDomain(s, values)}
                  band={s.normal}
                  bandLabel={t.trends.normal}
                  height={130}
                  hoveredValue={hovered ? Number(hovered[s.key]) : null}
                />
              );
            })}
          </div>
          <SeriesTable series={series} showSeconds={showSeconds} />
        </>
      )}

      <section>
        <h3 className="mb-2 text-sm font-semibold">{t.patient.alertsInWindow}</h3>
        {alerts.length === 0 ? (
          <p className="text-sm text-neutral-500">{t.patient.none}</p>
        ) : (
          <ul className="divide-y divide-neutral-200 text-sm dark:divide-neutral-800">
            {alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${severityBadge[a.severity]}`}>
                  {sev(a.severity)}
                </span>
                <span className="tabular-nums text-neutral-500">
                  {fmt.dateTime(a.created_at)}
                </span>
                <span>{t.board.alertMessage(a.score, sev(a.severity), a.message.startsWith("Escalated"))}</span>
                <span className="ml-auto text-xs text-neutral-500">
                  {STATUS_LABEL[locale][a.status]}
                  {a.acknowledged_at && ` · ${t.patient.ackAfter(minutesBetween(a.created_at, a.acknowledged_at))}`}
                </span>
                <div className="basis-full">
                  <EscalationLine alert={a} now={now} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ObservationPanel({
  patientId,
  monitoring,
  canChange,
  hours,
  latest,
  now,
}: {
  patientId: string;
  monitoring: Monitoring;
  canChange: boolean;
  hours: number;
  latest: RawReading | null;
  now: number;
}) {
  const { locale, t, fmt } = useI18n();
  const spot = monitoring === "spot";
  const plan = spot ? observationPlan(latest, new Date(now)) : null;

  return (
    <section
      aria-label={t.obs.section}
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
    >
      <div className="text-sm">
        <p className="font-medium">{t.obs.title(spot)}</p>
        {plan ? (
          <p suppressHydrationWarning>
            <span className="text-neutral-500">
              {plan.status === "none" ? t.obs.startsAfterFirst : t.obs.news2(frequencyLabel(plan.frequency, locale))}
              {" · "}
            </span>
            <span className={planText[plan.status]}>
              {plan.status === "overdue" || plan.status === "none" ? "⚠ " : ""}
              {describePlan(plan, locale)}
            </span>
            {plan.dueAt && <span className="text-neutral-500"> · {t.obs.due(fmt.time(plan.dueAt))}</span>}
          </p>
        ) : (
          <p className="text-neutral-500">{t.obs.streams}</p>
        )}
      </div>
      {canChange && (
        <form action={setMonitoring}>
          <input type="hidden" name="id" value={patientId} />
          <input type="hidden" name="hours" value={hours} />
          <input type="hidden" name="monitoring" value={spot ? "continuous" : "spot"} />
          <button className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700">
            {spot ? t.obs.attachMonitor : t.obs.switchToSpot}
          </button>
        </form>
      )}
    </section>
  );
}

function minutesBetween(a: string, b: string) {
  return Math.max(0, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60_000));
}

function inRange(v: number, [lo, hi]: [number, number]) {
  return v >= lo && v <= hi;
}

function Tile({
  label,
  value,
  unit,
  out,
  emphasis,
}: {
  label: string;
  value: string | number;
  unit?: string;
  out?: boolean;
  emphasis?: boolean;
}) {
  const { t } = useI18n();
  return (
    <div
      className={`rounded-lg border p-3 ${
        out ? "border-amber-500/70 bg-amber-500/5" : "border-neutral-200 dark:border-neutral-800"
      }`}
    >
      <p className="text-[11px] uppercase tracking-wide text-neutral-500">{label}</p>
      <p className={`${emphasis ? "text-3xl" : "text-2xl"} font-bold tabular-nums`}>
        {value}
        {unit && <span className="ml-1 text-xs font-normal text-neutral-500">{unit}</span>}
      </p>
      {out && <p className="text-[11px] text-amber-700 dark:text-amber-400">{t.patient.outsideNormal}</p>}
    </div>
  );
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

const M = { top: 10, right: 12, bottom: 22, left: 40 };

function TrendChart({
  title,
  agg,
  unit,
  decimals,
  values,
  times,
  domain,
  band,
  bandLabel,
  thresholds = [],
  markers = [],
  xDomain,
  ticks,
  bucketMs,
  height,
  hoverT,
  hoveredValue,
  onHover,
  showSeconds,
}: {
  title: string;
  /** How each bucket summarises its readings, shown next to the value. */
  agg: string;
  unit: string;
  decimals: number;
  values: number[];
  times: number[];
  domain: [number, number];
  band: [number, number];
  bandLabel: string;
  thresholds?: { value: number; label: string }[];
  markers?: { t: number; severity: AlertSeverity; label: string }[];
  xDomain: [number, number];
  ticks: number[];
  bucketMs: number;
  height: number;
  hoverT: number | null;
  hoveredValue: number | null;
  onHover: (t: number | null) => void;
  showSeconds: boolean;
}) {
  const i18n = useI18n();
  const fmtTime = (v: number, seconds = false) => i18n.fmt.time(v, seconds);
  const [ref, width] = useWidth<HTMLDivElement>();
  const plotW = Math.max(10, width - M.left - M.right);
  const plotH = height - M.top - M.bottom;
  const x = (t: number) => M.left + ((t - xDomain[0]) / (xDomain[1] - xDomain[0])) * plotW;
  const y = (v: number) => M.top + (1 - (v - domain[0]) / (domain[1] - domain[0])) * plotH;
  const clampY = (v: number) => y(Math.min(domain[1], Math.max(domain[0], v)));

  // Break the line where readings are missing, instead of drawing across the gap.
  let d = "";
  values.forEach((v, i) => {
    const gap = i === 0 || times[i] - times[i - 1] > bucketMs * 2.5;
    d += `${gap ? "M" : "L"}${x(times[i]).toFixed(1)},${y(v).toFixed(1)}`;
  });

  const yTicks = [domain[0], band[0], band[1], ...thresholds.map((t) => t.value), domain[1]]
    .filter((v) => v >= domain[0] && v <= domain[1])
    .sort((a, b) => b - a)
    .filter((v, i, arr) => i === 0 || y(v) - y(arr[i - 1]) >= 12);

  const lastV = values.at(-1);
  const hi = hoverT != null && hoverT >= xDomain[0] ? hoverT : null;
  const hiIndex = hi == null ? -1 : times.indexOf(hi);
  const readout = hiIndex >= 0 ? hoveredValue : lastV;
  const readoutT = hiIndex >= 0 ? hi : times.at(-1);

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!times.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = xDomain[0] + ((e.clientX - rect.left - M.left) / plotW) * (xDomain[1] - xDomain[0]);
    let best = 0;
    for (let i = 1; i < times.length; i++) if (Math.abs(times[i] - t) < Math.abs(times[best] - t)) best = i;
    onHover(times[best]);
  }

  return (
    <figure className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
      <figcaption className="flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium">{title}</span>
        <span className="text-sm tabular-nums">
          {readout == null ? "–" : i18n.fmt.number(readout, decimals)}
          {unit && <span className="ml-1 text-xs text-neutral-500">{unit}</span>}
          <span className="ml-2 text-xs text-neutral-500">
            {agg}
            {readoutT != null && ` · ${fmtTime(readoutT, showSeconds)}`}
          </span>
        </span>
      </figcaption>
      <div ref={ref} className="mt-1">
        <svg
          width={width}
          height={height}
          role="img"
          aria-label={i18n.t.trends.overTime(title)}
          className="block touch-none select-none"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => onHover(null)}
        >
          <rect
            x={M.left}
            width={plotW}
            y={clampY(band[1])}
            height={Math.max(0, clampY(band[0]) - clampY(band[1]))}
            className="fill-neutral-500/10"
          />
          <text x={M.left + 4} y={clampY(band[0]) - 4} className="fill-neutral-500 text-[10px]">
            {bandLabel}
          </text>

          {yTicks.map((v) => (
            <g key={v}>
              <line x1={M.left} x2={M.left + plotW} y1={y(v)} y2={y(v)} className="stroke-neutral-200 dark:stroke-neutral-800" />
              <text x={M.left - 6} y={y(v) + 3} textAnchor="end" className="fill-neutral-500 text-[10px] tabular-nums">
                {Number(v.toFixed(decimals))}
              </text>
            </g>
          ))}
          {thresholds.map((t) => (
            <text key={t.label} x={M.left + 4} y={y(t.value) - 3} className="fill-neutral-500 text-[10px]">
              {t.label}
            </text>
          ))}

          {ticks.map((t) => (
            <text key={t} x={x(t)} y={height - 6} textAnchor="middle" className="fill-neutral-500 text-[10px] tabular-nums">
              {fmtTime(t)}
            </text>
          ))}

          {markers.map((m, i) => (
            <g key={i} className={severityText[m.severity]}>
              <title>{`${m.label} · ${fmtTime(m.t, true)}`}</title>
              <line x1={x(m.t)} x2={x(m.t)} y1={M.top} y2={M.top + plotH} className="stroke-current opacity-40" />
              <path
                d={`M${x(m.t) - 5},${M.top - 2} L${x(m.t) + 5},${M.top - 2} L${x(m.t)},${M.top + 6} Z`}
                className="fill-current"
              />
            </g>
          ))}

          <path d={d} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-sky-600 dark:stroke-sky-400" />
          {lastV != null && hiIndex < 0 && (
            <circle
              cx={x(times.at(-1)!)}
              cy={y(lastV)}
              r={4}
              strokeWidth={2}
              className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-neutral-950"
            />
          )}

          {hiIndex >= 0 && (
            <>
              <line x1={x(hi!)} x2={x(hi!)} y1={M.top} y2={M.top + plotH} className="stroke-neutral-400" />
              <circle
                cx={x(hi!)}
                cy={y(values[hiIndex])}
                r={4}
                strokeWidth={2}
                className="fill-sky-600 stroke-white dark:fill-sky-400 dark:stroke-neutral-950"
              />
            </>
          )}
        </svg>
      </div>
    </figure>
  );
}

function SeriesTable({ series, showSeconds }: { series: SeriesPoint[]; showSeconds: boolean }) {
  const { t, fmt } = useI18n();
  return (
    <details className="rounded-lg border border-neutral-200 p-3 text-sm dark:border-neutral-800">
      <summary className="cursor-pointer text-neutral-500">{t.trends.showTable}</summary>
      <div className="mt-2 max-h-80 overflow-auto">
        <table className="w-full text-left tabular-nums">
          <thead className="sticky top-0 bg-background text-xs uppercase text-neutral-500">
            <tr>
              <th className="py-1 pr-3 font-medium">{t.trends.time}</th>
              <th className="py-1 pr-3 font-medium">{t.board.ews}</th>
              {VITAL_SPECS.map((s) => (
                <th key={s.key} className="py-1 pr-3 font-medium">
                  {t.vitals[s.key].label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...series].reverse().map((p) => (
              <tr key={p.bucket} className="border-t border-neutral-100 dark:border-neutral-900">
                <td className="py-1 pr-3 text-neutral-500">{fmt.time(p.bucket, showSeconds)}</td>
                <td className="py-1 pr-3">{p.score ?? "–"}</td>
                {VITAL_SPECS.map((s) => (
                  <td key={s.key} className="py-1 pr-3">
                    {fmt.number(Number(p[s.key]), s.decimals)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
