import { FlashNote } from "@/components/FlashNote";
import { AudioButton } from "@/components/AudioButton";
import { QuickOutreachPanel } from "@/components/QuickOutreachPanel";
import { Card, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { saveVoiceScriptAction } from "@/app/actions/ops";

export default async function OpsVoicePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;
  const [scripts, orders] = await Promise.all([
    db.voiceScript.findMany({ orderBy: [{ key: "asc" }, { locale: "asc" }] }),
    db.order.findMany({
      where: { status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true, code: true, title: true },
      take: 10,
    }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.voice.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "ops.voice.body")}</p>

      <QuickOutreachPanel orders={orders} />

      <div className="space-y-3">
        {scripts.map((script) => (
          <Card key={script.id} title={`${script.key} · ${script.locale}`}>
            <form action={saveVoiceScriptAction} className="space-y-2">
              <input type="hidden" name="key" value={script.key} />
              <input type="hidden" name="locale" value={script.locale} />
              <textarea name="text" defaultValue={script.text} rows={2} className={inputClass} aria-label={script.key} />
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white">
                  {t(locale, "common.save")}
                </button>
                <AudioButton text={script.text} locale={script.locale} label={t(locale, "common.speak")} />
              </div>
            </form>
          </Card>
        ))}
      </div>
    </div>
  );
}
