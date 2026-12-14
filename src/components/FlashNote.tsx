import { t, type Locale } from "@/lib/i18n";
import { readFlash, type Flash } from "@/lib/flash";
import { Banner } from "./ui";

function errorText(locale: Locale, code: string): string {
  if (code === "UNEXPECTED") return t(locale, "common.error");
  if (code.startsWith("BLOCKED:")) {
    return t(locale, "errors.BLOCKED", { reason: code.slice("BLOCKED:".length) });
  }
  const key = `errors.${code}`;
  const translated = t(locale, key);
  return translated === key ? t(locale, "common.error") : translated;
}

export function FlashNote({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: { ok?: string; err?: string };
}) {
  const flash: Flash = readFlash(searchParams);
  if (flash.err) {
    return (
      <div className="mb-4">
        <Banner tone="danger">{errorText(locale, flash.err)}</Banner>
      </div>
    );
  }
  if (flash.ok) {
    return (
      <div className="mb-4">
        <Banner tone="success">{t(locale, `flash.${flash.ok}`)}</Banner>
      </div>
    );
  }
  return null;
}
