import Link from "next/link";
import { bedLabel, handoverToText, SEVERITY_LABEL, type AlertSeverity } from "@wardwatch/shared";
import { wardName } from "@/i18n/dictionary";
import { getI18n } from "@/i18n/server";
import { loadHandoverData } from "@/lib/handover-data";
import { loadSession } from "@/lib/session";
import { AppHeader, NoWard } from "../app-header";
import { AiHandover } from "./ai-handover";
import { CopyButton } from "./copy-button";

const SHIFT_HOURS = [8, 12];
const badge: Record<AlertSeverity, string> = {
  low: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  medium: "bg-yellow-500/15 text-yellow-700 dark:text-yellow-300",
  high: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  critical: "bg-red-500/20 text-red-700 dark:text-red-300",
};

export default async function HandoverPage({
  searchParams,
}: {
  searchParams: Promise<{ ward?: string; hours?: string }>;
}) {
  const params = await searchParams;
  const hours = SHIFT_HOURS.includes(Number(params.hours)) ? Number(params.hours) : 8;
  const { supabase, api, me, wards, ward } = await loadSession(params.ward);
  const { locale, t, fmt } = await getI18n();
  const header = <AppHeader me={me} wards={wards} ward={ward} path="/handover" />;

  if (!ward) {
    return (
      <main className="mx-auto max-w-3xl p-6">
        {header}
        <NoWard userId={me.id} />
      </main>
    );
  }

  const { since, until, handover: h } = await loadHandoverData(supabase, api, ward, hours);
  const totals = h.totals;
  const name = wardName(t, ward);
  const stats = [
    [t.handover.stats.alerts, totals.alerts],
    [t.handover.stats.critical, totals.critical],
    [t.handover.stats.active, totals.stillActive],
    [t.handover.stats.unacknowledged, totals.unacknowledged],
    [t.handover.stats.escalated, totals.escalated],
    [t.handover.stats.medianAck, totals.medianAckMinutes == null ? "–" : `${Math.round(totals.medianAckMinutes)} min`],
  ] as const;

  return (
    <main className="mx-auto max-w-5xl p-6">
      {header}

      <div className="mt-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t.handover.title(name)}</h2>
          <p className="text-sm text-neutral-500">
            {fmt.dateTime(since)} – {fmt.time(until)}
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          {SHIFT_HOURS.map((n) => (
            <Link
              key={n}
              href={`/handover?ward=${ward.code}&hours=${n}`}
              className={`rounded-md px-3 py-1.5 text-sm ${
                n === hours ? "bg-neutral-900 text-white dark:bg-white dark:text-black" : "border border-neutral-300 dark:border-neutral-700"
              }`}
            >
              {t.handover.lastHours(n)}
            </Link>
          ))}
          <CopyButton text={handoverToText(h, name, "Europe/Copenhagen", locale)} />
        </div>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
            <dt className="text-xs text-neutral-500">{label}</dt>
            <dd className="text-2xl font-bold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <table className="mt-6 w-full text-left text-sm">
        <thead className="text-xs uppercase text-neutral-500">
          <tr className="border-b border-neutral-200 dark:border-neutral-800">
            <th className="py-2 pr-3 font-medium">{t.handover.cols.bed}</th>
            <th className="py-2 pr-3 font-medium">{t.handover.cols.patient}</th>
            <th className="py-2 pr-3 font-medium">{t.handover.cols.score}</th>
            <th className="py-2 pr-3 font-medium">{t.handover.cols.trend}</th>
            <th className="py-2 pr-3 font-medium">{t.handover.cols.peak}</th>
            <th className="py-2 pr-3 font-medium">{t.handover.cols.alerts}</th>
            <th className="py-2 font-medium">{t.handover.cols.now}</th>
          </tr>
        </thead>
        <tbody>
          {h.patients.map((p) => (
            <tr key={p.patient.id} className="border-b border-neutral-100 dark:border-neutral-900">
              <td className="py-2 pr-3 text-neutral-500">{p.patient.bed ? bedLabel(p.patient.bed, locale) : "–"}</td>
              <td className="py-2 pr-3 font-medium">{p.patient.display_name}</td>
              <td className="py-2 pr-3 tabular-nums">{p.latestScore ?? "–"}</td>
              <td className={`py-2 pr-3 ${p.trend === "rising" ? "font-medium text-red-600 dark:text-red-400" : ""}`}>
                {t.handover.trend[p.trend]}
              </td>
              <td className="py-2 pr-3 tabular-nums">{p.maxScore ?? "–"}</td>
              <td className="py-2 pr-3 tabular-nums">
                {p.alertCount}
                {p.worstSeverity && <span className="ml-1 text-neutral-500">{t.handover.worst(SEVERITY_LABEL[locale][p.worstSeverity])}</span>}
              </td>
              <td className="py-2">
                {p.activeAlert ? (
                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${badge[p.activeAlert.severity]}`}>
                    {SEVERITY_LABEL[locale][p.activeAlert.severity]}
                    {p.activeAlert.status === "acknowledged" && ` · ${t.board.ack}`}
                  </span>
                ) : (
                  <span className="text-neutral-500">{t.handover.ok}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {h.patients.length === 0 && <p className="mt-4 text-sm text-neutral-500">{t.handover.noPatients}</p>}

      {h.patients.length > 0 && <AiHandover key={`${ward.code}-${hours}`} wardCode={ward.code} wardName={name} hours={hours} />}
    </main>
  );
}
