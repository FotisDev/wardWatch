"use client";

import { useState, useTransition } from "react";
import { draftToText } from "@wardwatch/shared";
import { draftHandoverNote, type DraftResult } from "./ai-actions";

const priorityStyle = {
  high: "bg-red-500/15 text-red-700 dark:text-red-300",
  medium: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  low: "bg-neutral-500/10 text-neutral-600 dark:text-neutral-300",
};
const fields = [
  ["S", "situation"],
  ["B", "background"],
  ["A", "assessment"],
  ["R", "recommendation"],
] as const;

export function AiHandover({ wardCode, wardName, hours }: { wardCode: string; wardName: string; hours: number }) {
  const [result, setResult] = useState<DraftResult | null>(null);
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);

  function generate() {
    setCopied(false);
    startTransition(async () => setResult(await draftHandoverNote(wardCode, hours)));
  }

  const draft = result?.ok ? result : null;
  const nameOf = (bed: string) => draft?.names[bed] ?? null;

  async function copy() {
    if (!draft) return;
    await navigator.clipboard.writeText(draftToText(draft.draft, nameOf, `Handover: ${wardName} (last ${hours}h)`));
    setCopied(true);
  }

  return (
    <section className="mt-8 rounded-lg border border-neutral-200 p-4 dark:border-neutral-800" aria-label="AI handover draft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">SBAR handover draft</h3>
          <p className="text-sm text-neutral-500">
            Written by Claude from this shift&apos;s data. Only bed numbers and vitals are sent, never names or MRNs.
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          {draft && (
            <button onClick={copy} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700">
              {copied ? "Copied" : "Copy draft"}
            </button>
          )}
          <button
            onClick={generate}
            disabled={pending}
            className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-black"
          >
            {pending ? "Drafting…" : draft ? "Redraft" : "Draft with AI"}
          </button>
        </div>
      </div>

      {pending && !draft && (
        <p className="mt-4 text-sm text-neutral-500" aria-live="polite">
          Reading the shift and writing the handover. This usually takes 10–30 seconds.
        </p>
      )}
      {result && !result.ok && (
        <p className="mt-4 rounded-md bg-red-500/10 px-3 py-2 text-sm text-red-600 dark:text-red-400">{result.error}</p>
      )}

      {draft && (
        <div className={`mt-4 space-y-4 ${pending ? "opacity-50" : ""}`}>
          <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            AI draft. Check every line against the patient before you hand over.
          </p>
          <p className="text-sm">{draft.draft.overview}</p>

          <ol className="space-y-3">
            {draft.draft.patients.map((p) => (
              <li key={p.bed} className="rounded-md border border-neutral-200 p-3 dark:border-neutral-800">
                <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                  {p.bed}
                  {nameOf(p.bed) && <span>· {nameOf(p.bed)}</span>}
                  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${priorityStyle[p.priority]}`}>
                    {p.priority} priority
                  </span>
                </p>
                <dl className="mt-2 grid gap-1 text-sm sm:grid-cols-[1.5rem_1fr]">
                  {fields.map(([letter, key]) => (
                    <div key={key} className="contents">
                      <dt className="font-semibold text-neutral-500" title={key}>
                        {letter}
                      </dt>
                      <dd>{p[key]}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ol>

          {draft.draft.ward_tasks.length > 0 && (
            <div>
              <h4 className="text-sm font-semibold">Ward tasks</h4>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {draft.draft.ward_tasks.map((t, i) => (
                  <li key={i}>{t}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-neutral-500">
            {draft.model} · {new Date(draft.generatedAt).toLocaleTimeString("en-GB", { timeZone: "Europe/Copenhagen" })}
          </p>
        </div>
      )}
    </section>
  );
}
