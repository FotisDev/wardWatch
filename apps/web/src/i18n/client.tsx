"use client";

import { createContext, useContext, useMemo } from "react";
import type { Locale } from "@wardwatch/shared";
import { dictionaries } from "./dictionary";
import { formatter } from "./format";

// Only the locale crosses the server/client boundary; the dictionary has functions, so each side imports it.
const LocaleContext = createContext<Locale>("en");

export function I18nProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useI18n() {
  const locale = useContext(LocaleContext);
  return useMemo(() => ({ locale, t: dictionaries[locale], fmt: formatter(locale) }), [locale]);
}
