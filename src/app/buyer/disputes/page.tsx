import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";

export default async function BuyerDisputesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("BUYER");
  const locale = await getLocale();
  const sp = await searchParams;

  const disputes = await db.dispute.findMany({
    where: { order: { buyerId: user.buyerId ?? "" } },
    include: { order: true },
    orderBy: { openedAt: "desc" },
  });

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "buyer.disputes.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "leader.disputes.window")}</p>
      {disputes.length === 0 ? (
        <EmptyState title={t(locale, "buyer.disputes.none")} />
      ) : (
        <div className="space-y-3">
          {disputes.map((dispute) => (
            <Card key={dispute.id} title={dispute.order.title} subtitle={dispute.reason}>
              <Badge tone={dispute.status === "RESOLVED" ? "success" : "warning"}>
                {t(locale, `status.${dispute.status === "OPS_RULING" ? "OPEN" : dispute.status}`)}
              </Badge>
              {dispute.resolution ? <p className="mt-2 text-ink">{dispute.resolution}</p> : null}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
