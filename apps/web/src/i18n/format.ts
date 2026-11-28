import { intlTag, type Locale } from "@wardwatch/shared";

const TZ = "Europe/Copenhagen";
const toDate = (v: string | number | Date) => (v instanceof Date ? v : new Date(v));

/** Date and time formatting in the ward's time zone, in the reader's language. */
export function formatter(locale: Locale) {
  const tag = intlTag(locale);
  return {
    dateTime: (v: string | number | Date) =>
      toDate(v).toLocaleString(tag, { timeZone: TZ, dateStyle: "short", timeStyle: "short" }),
    dateTimeSeconds: (v: string | number | Date) => toDate(v).toLocaleString(tag, { timeZone: TZ }),
    date: (v: string | number | Date) => toDate(v).toLocaleDateString(tag, { timeZone: TZ }),
    time: (v: string | number | Date, seconds = false) =>
      toDate(v).toLocaleTimeString(tag, {
        timeZone: TZ,
        hour: "2-digit",
        minute: "2-digit",
        ...(seconds ? { second: "2-digit" } : {}),
      }),
    /** 37.9 → "37,9" in Danish. */
    number: (v: number, decimals = 0) =>
      v.toLocaleString(tag, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }),
  };
}
export type Formatter = ReturnType<typeof formatter>;
