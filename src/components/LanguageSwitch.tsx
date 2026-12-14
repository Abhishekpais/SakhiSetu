"use client";

import { setLocaleAction } from "@/app/actions/locale";
import {
  LOCALE_LABEL,
  LOCALE_NAME,
  MAIN_LOCALES,
  OTHER_LOCALES,
  type Locale,
} from "@/lib/i18n/locales";

export function LanguageSwitch({ locale, path }: { locale: Locale; path: string }) {
  const isOtherActive = (OTHER_LOCALES as readonly string[]).includes(locale);

  return (
    <form action={setLocaleAction} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="path" value={path} />
      <span className="sr-only">Language</span>

      {MAIN_LOCALES.map((item) => (
        <button
          key={item}
          type="submit"
          name="locale"
          value={item}
          aria-pressed={item === locale}
          className={`min-h-[40px] rounded-pill border-2 px-3 text-sm font-semibold ${
            item === locale ? "border-teal bg-teal text-white" : "border-line bg-white text-ink"
          }`}
        >
          {LOCALE_LABEL[item]}
        </button>
      ))}

      <label className="inline-flex items-center">
        <span className="sr-only">Other languages</span>
        <select
          id="other-locale-select"
          aria-label="Other languages"
          name="otherLocale"
          value={isOtherActive ? locale : ""}
          onChange={(e) => {
            const val = e.target.value;
            if (!val) return;
            const form = e.currentTarget.form;
            if (!form) return;
            const hidden = form.querySelector<HTMLInputElement>('input[name="localeOverride"]');
            if (hidden) hidden.value = val;
            form.requestSubmit();
          }}
          className={`min-h-[40px] cursor-pointer rounded-pill border-2 px-2.5 text-sm font-semibold ${
            isOtherActive
              ? "border-teal bg-teal text-white"
              : "border-line bg-white text-ink"
          }`}
        >
          <option value="" disabled>
            More ▾
          </option>
          {OTHER_LOCALES.map((item) => (
            <option key={item} value={item} className="bg-white text-ink">
              {LOCALE_LABEL[item]} ({LOCALE_NAME[item]})
            </option>
          ))}
        </select>
      </label>
      <input type="hidden" name="localeOverride" value="" />
    </form>
  );
}
