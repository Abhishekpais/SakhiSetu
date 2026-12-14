import { FlashNote } from "@/components/FlashNote";
import { Card, Field, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatPaise } from "@/lib/money";
import { getPolicy } from "@/lib/policy";
import { requireRole } from "@/lib/auth";
import { approveAction, savePolicyAction } from "@/app/actions/ops";

export default async function OpsPolicyPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;
  const [policy, pending] = await Promise.all([
    getPolicy(),
    db.approval.findMany({ where: { kind: "POLICY_CHANGE", status: "REQUESTED" }, orderBy: { createdAt: "desc" } }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.policy.title")}</h1>

      {pending.length > 0 ? (
        <Card tone="today" title={t(locale, "ops.policy.pending")}>
          <ul className="space-y-2">
            {pending.map((approval) => (
              <li key={approval.id} className="flex flex-wrap items-center justify-between gap-2">
                <code className="text-xs text-muted">{approval.payload}</code>
                <form action={approveAction}>
                  <input type="hidden" name="approvalId" value={approval.id} />
                  <input type="hidden" name="back" value="/ops/policy" />
                  <button
                    type="submit"
                    disabled={approval.requestedById === user.id}
                    className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white disabled:opacity-40"
                  >
                    {t(locale, "ops.resets.approve")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card>
        <form action={savePolicyAction} className="grid gap-3 sm:grid-cols-2">
          <Field label={t(locale, "ops.policy.fee")}>
            <input name="feePct" type="number" min={0} max={30} defaultValue={policy.feePct} className={inputClass} />
          </Field>
          <Field label={t(locale, "ops.policy.quorum")}>
            <input name="quorumPct" type="number" min={1} max={100} defaultValue={policy.quorumPct} className={inputClass} />
          </Field>
          <Field label={t(locale, "ops.policy.window")}>
            <input name="voteWindowHours" type="number" min={1} max={168} defaultValue={policy.voteWindowHours} className={inputClass} />
          </Field>
          <Field label={t(locale, "ops.policy.limit")}>
            <input name="valueLimit" defaultValue={formatPaise(policy.valueLimitPaise)} className={inputClass} />
          </Field>
          <Field label={t(locale, "ops.policy.margin")}>
            <input name="marginPct" type="number" min={0} max={90} defaultValue={policy.marginPct} className={inputClass} />
          </Field>
          <div className="flex items-end">
            <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-semibold text-white">
              {t(locale, "ops.policy.save")}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
