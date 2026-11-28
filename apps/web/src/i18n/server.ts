import { cookies } from "next/headers";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@wardwatch/shared";
import { dictionaries } from "./dictionary";
import { formatter } from "./format";

export const LOCALE_COOKIE = "ww_locale";

export async function getLocale(): Promise<Locale> {
  const value = (await cookies()).get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** Strings and formatters for server components and server actions. */
export async function getI18n() {
  const locale = await getLocale();
  return { locale, t: dictionaries[locale], fmt: formatter(locale) };
}
