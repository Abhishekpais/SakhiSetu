import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { approveAction, ruleDisputeAction } from "@/app/actions/ops";

export default async function OpsDisputesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;

  const [disputes, approvals] = await Promise.all([
    db.dispute.findMany({ include: { order: true }, orderBy: { openedAt: "desc" } }),
    db.approval.findMany({ where: { kind: "DISPUTE_RULING", status: "REQUESTED" } }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.disputes.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "ops.disputes.dualNote")}</p>

      {disputes.length === 0 ? (
        <EmptyState title={t(locale, "buyer.disputes.none")} />
      ) : (
        <div className="space-y-3">
          {disputes.map((dispute) => {
            const approval = approvals.find((row) => row.targetId === dispute.id);
            return (
              <Card key={dispute.id} title={dispute.order.title} subtitle={dispute.reason}>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={dispute.status === "RESOLVED" ? "success" : "warning"}>{dispute.status}</Badge>
                  <span className="text-sm text-muted">{dispute.raisedByRole}</span>
                  <span className="text-sm text-muted">{dispute.deadlineAt.toISOString().slice(0, 10)}</span>
                </div>
                {dispute.resolution ? <p className="mt-2 text-ink">{dispute.resolution}</p> : null}

                {approval ? (
                  <form action={approveAction} className="mt-3">
                    <input type="hidden" name="approvalId" value={approval.id} />
                    <input type="hidden" name="back" value="/ops/disputes" />
                    <button
                      type="submit"
                      disabled={approval.requestedById === user.id}
                      className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-semibold text-white disabled:opacity-40"
                    >
                      {t(locale, "ops.resets.approve")}
                    </button>
                  </form>
                ) : dispute.status !== "RESOLVED" ? (
                  <form action={ruleDisputeAction} className="mt-3 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="disputeId" value={dispute.id} />
                    <input name="resolution" required aria-label={t(locale, "ops.disputes.rule")} className={`${inputClass} max-w-sm`} />
                    <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-white px-3 font-semibold text-teal">
                      {t(locale, "ops.disputes.rule")}
                    </button>
                  </form>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
