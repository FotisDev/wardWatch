"use client";

import { useState } from "react";
import { useI18n } from "@/i18n/client";

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        onClick={async () => {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
        className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700"
      >
        {copied ? t.handover.copied : t.handover.copyText}
      </button>
      <button
        onClick={() => window.print()}
        className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm dark:border-neutral-700"
      >
        {t.handover.print}
      </button>
    </>
  );
}
