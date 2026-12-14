import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, Field, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { raiseDisputeAction, settleDisputeAction } from "@/app/actions/leader";

export default async function LeaderDisputesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const [disputes, orders] = await Promise.all([
    db.dispute.findMany({
      where: { order: { shgId: user.shgId } },
      include: { order: true },
      orderBy: { openedAt: "desc" },
    }),
    db.order.findMany({ where: { shgId: user.shgId }, orderBy: { createdAt: "desc" }, take: 20 }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "leader.disputes.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "leader.disputes.window")}</p>

      {disputes.length === 0 ? (
        <EmptyState title={t(locale, "leader.disputes.none")} />
      ) : (
        <div className="space-y-3">
          {disputes.map((dispute) => (
            <Card key={dispute.id} title={dispute.order.title} subtitle={dispute.reason}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={dispute.status === "RESOLVED" ? "success" : dispute.status === "OPS_RULING" ? "warning" : "info"}>
                  {t(locale, `status.${dispute.status === "OPS_RULING" ? "OPEN" : dispute.status}`)}
                </Badge>
                <span className="text-sm text-muted">{dispute.raisedByRole}</span>
              </div>
              {dispute.resolution ? <p className="mt-2 text-ink">{dispute.resolution}</p> : null}
              {dispute.status !== "RESOLVED" ? (
                <form action={settleDisputeAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="disputeId" value={dispute.id} />
                  <input name="resolution" required aria-label={t(locale, "leader.disputes.raise")} className={`${inputClass} max-w-sm`} />
                  <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white">
                    {t(locale, "common.confirm")}
                  </button>
                </form>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Card title={t(locale, "leader.disputes.raise")}>
        <form action={raiseDisputeAction} className="space-y-2">
          <Field label={t(locale, "nav.leader.orders")}>
            <select name="orderId" required className={inputClass} defaultValue="">
              <option value="" disabled>
                —
              </option>
              {orders.map((order) => (
                <option key={order.id} value={order.id}>
                  {order.code} · {order.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t(locale, "leader.disputes.raise")}>
            <input name="reason" required className={inputClass} />
          </Field>
          <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-white px-4 font-semibold text-teal">
            {t(locale, "leader.disputes.raise")}
          </button>
        </form>
      </Card>
    </div>
  );
}
