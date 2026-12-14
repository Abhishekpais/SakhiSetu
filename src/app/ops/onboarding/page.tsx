import { FlashNote } from "@/components/FlashNote";
import { Card, Field, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { onboardLeaderAction, onboardShgAction } from "@/app/actions/ops";

export default async function OpsOnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;
  const shgs = await db.shg.findMany({ orderBy: { createdAt: "asc" } });

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.onboarding.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "ops.onboarding.body")}</p>

      <Card title={t(locale, "ops.onboarding.title")}>
        <form action={onboardShgAction} className="grid gap-2 sm:grid-cols-2">
          <Field label={t(locale, "common.name")}>
            <input name="name" required className={inputClass} placeholder="Shakti Mahila Sangha" />
          </Field>
          <Field label={t(locale, "common.loginId")}>
            <input name="code" required className={inputClass} placeholder="KA-0512" />
          </Field>
          <Field label="Village">
            <input name="village" required className={inputClass} />
          </Field>
          <Field label="Bank account">
            <input name="bankAccount" required pattern="\d{9,18}" className={inputClass} placeholder="123456789012" />
          </Field>
          <Field label="IFSC">
            <input name="bankIfsc" required className={inputClass} placeholder="HDFC0001234" />
          </Field>
          <div className="flex items-end">
            <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-semibold text-white">
              {t(locale, "ops.onboarding.create")}
            </button>
          </div>
        </form>
      </Card>

      <Card title={t(locale, "common.leader")}>
        <form action={onboardLeaderAction} className="grid gap-2 sm:grid-cols-2">
          <Field label={t(locale, "common.appName")}>
            <select name="shgId" required className={inputClass} defaultValue={shgs[0]?.id ?? ""}>
              {shgs.map((shg) => (
                <option key={shg.id} value={shg.id}>
                  {shg.code} · {shg.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t(locale, "common.name")}>
            <input name="name" required className={inputClass} />
          </Field>
          <Field label="Phone (for SMS and the PIN call)">
            <input name="phone" required pattern="\d{10}" className={inputClass} placeholder="9876543210" />
          </Field>
          <Field label="Member number">
            <input name="memberNo" type="number" min={1} required className={inputClass} defaultValue={1} />
          </Field>
          <div className="flex items-end">
            <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-semibold text-white">
              {t(locale, "ops.onboarding.create")}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
