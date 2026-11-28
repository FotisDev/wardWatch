"use client";

import { useMemo, useState } from "react";
import { createApi, ewsBreakdown, ewsRisk, type Consciousness, type EwsParts } from "@wardwatch/shared";
import { createClient } from "@/lib/supabase/client";

const fields = [
  { key: "heart_rate", label: "Heart rate", unit: "bpm", step: 1, min: 20, max: 250 },
  { key: "resp_rate", label: "Resp. rate", unit: "/min", step: 1, min: 2, max: 70 },
  { key: "spo2", label: "SpO₂", unit: "%", step: 1, min: 50, max: 100 },
  { key: "systolic_bp", label: "Systolic BP", unit: "mmHg", step: 1, min: 40, max: 280 },
  { key: "temperature", label: "Temperature", unit: "°C", step: 0.1, min: 30, max: 43 },
] as const;
type FieldKey = (typeof fields)[number]["key"];

const consciousnessOptions: { value: Consciousness; label: string }[] = [
  { value: "alert", label: "A · Alert" },
  { value: "confusion", label: "C · New confusion" },
  { value: "voice", label: "V · Responds to voice" },
  { value: "pain", label: "P · Responds to pain" },
  { value: "unresponsive", label: "U · Unresponsive" },
];

const riskStyle = {
  low: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300",
  "low-medium": "bg-yellow-500/15 text-yellow-800 dark:text-yellow-300",
  medium: "bg-orange-500/15 text-orange-800 dark:text-orange-300",
  high: "bg-red-500/20 text-red-800 dark:text-red-300",
};
const riskLabel = {
  low: "Low risk",
  "low-medium": "Low–medium risk: a single parameter scored 3",
  medium: "Medium risk: urgent review",
  high: "High risk: emergency response",
};

const input =
  "w-full rounded-md border border-neutral-300 bg-transparent px-2 py-1.5 text-sm tabular-nums outline-none focus:border-neutral-500 dark:border-neutral-700";

export function RecordVitals({ patientId, defaultOpen }: { patientId: string; defaultOpen: boolean }) {
  const supabase = useMemo(() => createClient(), []);
  const [values, setValues] = useState<Record<FieldKey, string>>({
    heart_rate: "",
    resp_rate: "",
    spo2: "",
    systolic_bp: "",
    temperature: "",
  });
  const [onOxygen, setOnOxygen] = useState(false);
  const [consciousness, setConsciousness] = useState<Consciousness>("alert");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const numbers = Object.fromEntries(fields.map((f) => [f.key, Number(values[f.key])])) as Record<FieldKey, number>;
  const complete = fields.every((f) => values[f.key].trim() !== "" && Number.isFinite(numbers[f.key]));
  const preview = complete ? ewsBreakdown({ ...numbers, on_oxygen: onOxygen, consciousness }) : null;
  const risk = preview ? ewsRisk(preview.total, preview.maxSingle) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const row = await createApi(supabase).recordVitals({
        patient_id: patientId,
        ...numbers,
        on_oxygen: onOxygen,
        consciousness,
      });
      setSaved(`Saved at ${new Date(row.recorded_at).toLocaleTimeString("en-GB", { timeZone: "Europe/Copenhagen", hour: "2-digit", minute: "2-digit" })} · EWS ${row.score}`);
      setValues({ heart_rate: "", resp_rate: "", spo2: "", systolic_bp: "", temperature: "" });
      setOnOxygen(false);
      setConsciousness("alert");
    } catch (err) {
      setError(
        err && typeof err === "object" && "issues" in err
          ? "Check the values: one or more are outside the plausible range."
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <details open={defaultOpen} className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800">
      <summary className="cursor-pointer text-sm font-medium">Record observations</summary>
      <form onSubmit={submit} className="mt-3 space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {fields.map((f) => (
            <label key={f.key} className="text-xs text-neutral-500">
              {f.label} <span className="text-neutral-400">({f.unit})</span>
              <input
                type="number"
                inputMode="decimal"
                required
                step={f.step}
                min={f.min}
                max={f.max}
                value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                className={`mt-1 ${input} ${preview && preview.parts[f.key as keyof EwsParts] === 3 ? "border-red-500" : ""}`}
              />
              {/* Always reserve the line, so the form doesn't jump when points appear. */}
              <span className="mt-0.5 block min-h-4 text-[11px]">
                {preview && preview.parts[f.key as keyof EwsParts] > 0 && `+${preview.parts[f.key as keyof EwsParts]} pts`}
              </span>
            </label>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="text-xs text-neutral-500">
            Consciousness (ACVPU)
            <select
              value={consciousness}
              onChange={(e) => setConsciousness(e.target.value as Consciousness)}
              className={`mt-1 block ${input} ${consciousness !== "alert" ? "border-red-500" : ""}`}
            >
              {consciousnessOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 pb-1.5 text-sm">
            <input type="checkbox" checked={onOxygen} onChange={(e) => setOnOxygen(e.target.checked)} />
            On supplemental oxygen
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p aria-live="polite" className="text-sm">
            {preview && risk ? (
              <span className={`rounded px-2 py-1 font-medium ${riskStyle[risk]}`}>
                NEWS2 {preview.total} · {riskLabel[risk]}
              </span>
            ) : (
              <span className="text-neutral-500">Fill in all five vitals to see the score.</span>
            )}
          </p>
          <button
            disabled={busy || !complete}
            className="rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 dark:bg-white dark:text-black"
          >
            {busy ? "Saving..." : "Save observations"}
          </button>
        </div>
        {error && <p className="rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        {saved && (
          <p className="rounded-md bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-400">{saved}</p>
        )}
      </form>
    </details>
  );
}
