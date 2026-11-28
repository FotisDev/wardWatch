import { LOCALES, type Locale } from "@wardwatch/shared";
import { setLocale } from "@/i18n/actions";

/** EN | DA toggle. A plain form, so it works before any JavaScript has loaded. */
export function LocaleSwitch({ locale, label }: { locale: Locale; label: string }) {
  return (
    <form action={setLocale} className="flex overflow-hidden rounded-md border border-neutral-300 text-xs dark:border-neutral-700">
      <span className="sr-only">{label}</span>
      {LOCALES.map((l) => (
        <button
          key={l}
          name="locale"
          value={l}
          aria-pressed={l === locale}
          lang={l}
          className={`px-2 py-1.5 font-medium uppercase ${
            l === locale ? "bg-neutral-900 text-white dark:bg-white dark:text-black" : "text-neutral-500 hover:text-foreground"
          }`}
        >
          {l}
        </button>
      ))}
    </form>
  );
}
