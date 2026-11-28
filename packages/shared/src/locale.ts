import type { AlertSeverity, AlertStatus, AppRole } from "./schemas";

export type Locale = "en" | "da";
export const LOCALES: Locale[] = ["en", "da"];
export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(v: unknown): v is Locale {
  return v === "en" || v === "da";
}

/** BCP 47 tag for Intl formatting: British English for the clinical date order, Danish otherwise. */
export function intlTag(locale: Locale) {
  return locale === "da" ? "da-DK" : "en-GB";
}

/** "Bed 3" → "Seng 3" in Danish. Labels that don't follow the pattern are shown as stored. */
export function bedLabel(label: string | null | undefined, locale: Locale): string {
  if (!label) return locale === "da" ? "Ingen seng" : "No bed";
  if (locale === "en") return label;
  return label.replace(/^Bed\b/, "Seng");
}

export const SEVERITY_LABEL: Record<Locale, Record<AlertSeverity, string>> = {
  en: { low: "low", medium: "medium", high: "high", critical: "critical" },
  da: { low: "lav", medium: "middel", high: "høj", critical: "kritisk" },
};

export const STATUS_LABEL: Record<Locale, Record<AlertStatus, string>> = {
  en: { open: "open", acknowledged: "acknowledged", resolved: "resolved" },
  da: { open: "åben", acknowledged: "kvitteret", resolved: "afsluttet" },
};

export const ROLE_LABEL: Record<Locale, Record<AppRole, string>> = {
  en: { nurse: "nurse", charge_nurse: "charge nurse", admin: "admin" },
  da: { nurse: "sygeplejerske", charge_nurse: "ansvarshavende sygeplejerske", admin: "administrator" },
};

/** Who an unacknowledged alert goes to at each escalation level. */
export const ESCALATION_TARGET_LABEL: Record<Locale, Record<1 | 2, string>> = {
  en: { 1: "charge nurse", 2: "on-call team" },
  da: { 1: "ansvarshavende sygeplejerske", 2: "vagthavende team" },
};

/** Observation frequencies from observationPlan(), keyed by their English value. */
export const FREQUENCY_LABEL: Record<Locale, Record<string, string>> = {
  en: {},
  da: {
    "12-hourly": "hver 12. time",
    "4-hourly": "hver 4. time",
    hourly: "hver time",
    continuous: "kontinuerligt",
    "no observations yet": "ingen målinger endnu",
  },
};

export function frequencyLabel(frequency: string, locale: Locale) {
  return FREQUENCY_LABEL[locale][frequency] ?? frequency;
}
