import type { ReactNode } from "react";
import { t, type Locale } from "@/lib/i18n";
import { AudioButton } from "./AudioButton";

/**
 * The companion appears in every portal as this panel. It guides and explains.
 * It cannot vote, approve, pay or change a PIN, and no PIN is ever passed to it.
 */
export function NextStepPanel({
  locale,
  text,
  title,
  extra,
}: {
  locale: Locale;
  text: string;
  title?: string;
  extra?: ReactNode;
}) {
  return (
    <section
      aria-labelledby="companion-heading"
      className="rounded-card border-2 border-teal bg-[#eef5f3] p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-teal">
            {t(locale, "common.companion")}
          </p>
          <h2 id="companion-heading" className="mt-1 text-lg font-bold text-ink">
            {title ?? t(locale, "common.nextStepTitle")}
          </h2>
          <p className="mt-1 text-base text-ink">{text}</p>
        </div>
        <AudioButton text={text} locale={locale} compact label={t(locale, "common.speak")} />
      </div>
      {extra ? <div className="mt-3">{extra}</div> : null}
      <p className="mt-3 text-xs text-muted">
        This guide can explain only. It cannot vote, approve, pay or change a PIN.
      </p>
    </section>
  );
}
