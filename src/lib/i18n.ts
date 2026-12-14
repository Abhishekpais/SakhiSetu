import { cookies } from "next/headers";
import { en } from "./i18n/en";
import { hi } from "./i18n/hi";
import { kn } from "./i18n/kn";
import {
  isLocale,
  LOCALE_LABEL,
  LOCALE_NAME,
  LOCALE_SPEECH,
  LOCALES,
  MAIN_LOCALES,
  OTHER_LOCALES,
  type Locale,
} from "./i18n/locales";
import { REGIONAL_DICTS } from "./i18n/regional";

export {
  isLocale,
  LOCALE_LABEL,
  LOCALE_NAME,
  LOCALE_SPEECH,
  LOCALES,
  MAIN_LOCALES,
  OTHER_LOCALES,
  type Locale,
};

export const LOCALE_COOKIE = "locale";

type Dict = Record<string, string>;
const DICTS: Record<Locale, Dict> = {
  en,
  hi,
  kn,
  ...REGIONAL_DICTS,
};

export async function getLocale(): Promise<Locale> {
  const store = await cookies();
  const value = store.get(LOCALE_COOKIE)?.value;
  return isLocale(value) ? value : "en";
}

export function t(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const raw = DICTS[locale]?.[key] ?? en[key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_match, name: string) =>
    vars[name] === undefined ? `{${name}}` : String(vars[name]),
  );
}

export function translator(locale: Locale) {
  return (key: string, vars?: Record<string, string | number>) => t(locale, key, vars);
}

export type Translate = ReturnType<typeof translator>;
