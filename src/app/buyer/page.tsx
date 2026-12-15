import Link from "next/link";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { RecentOrderTracker } from "@/components/RecentOrderTracker";
import { Badge, Card, EmptyState, Money, Stat } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { formatRupeesShort } from "@/lib/money";

export default async function BuyerDashboard({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("BUYER");
  const locale = await getLocale();
  const sp = await searchParams;

  const orders = await db.order.findMany({
    where: { buyerId: user.buyerId ?? "" },
    include: { invoice: true },
    orderBy: { createdAt: "desc" },
    take: 10,
  });
  const sampleProposals = await db.sampleProposal.findMany({
    where: user.buyerId ? { buyerId: user.buyerId } : { createdByUserId: user.id },
    select: { id: true, workflowStatus: true },
  });

  const openOrders = orders.filter((order) => !["CLOSED", "VOTE_REJECTED"].includes(order.status));
  const recentOrder = openOrders[0] ?? orders[0] ?? null;
  const balanceDue = orders.reduce((sum, order) => {
    if (order.status === "CLOSED" || order.status === "VOTE_REJECTED" || !order.invoice) return sum;
    if (order.invoice.status === "PAID") return sum;
    if (order.invoice.status === "ADVANCE_PAID") return sum + order.invoice.balancePaise;
    if (order.sampleApprovedAt) return sum + order.invoice.advancePaise + order.invoice.balancePaise;
    return sum;
  }, 0);
  const awaitingSample = orders.filter((order) => order.status === "SAMPLE_PENDING").length;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "buyer.dashboard.title")}</h1>
      <p className="text-sm text-muted">{user.displayName}</p>

      <NextStepPanel
        locale={locale}
        text={
          awaitingSample > 0
            ? t(locale, "buyer.sample.body")
            : openOrders[0]
              ? t(locale, `status.${openOrders[0].status}`)
              : t(locale, "buyer.orders.none")
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t(locale, "buyer.dashboard.orders")} value={orders.length} />
        <Stat label={t(locale, "buyer.dashboard.open")} value={openOrders.length} />
        <Stat label={t(locale, "buyer.dashboard.payDue")} value={<Money paise={balanceDue} />} />
      </div>

      <RecentOrderTracker
        locale={locale}
        order={recentOrder}
        href={recentOrder ? `/buyer/orders/${recentOrder.id}` : undefined}
      />

      <Card title={t(locale, "buyer.dashboard.orders")}>
        {orders.length === 0 ? (
          <EmptyState title={t(locale, "buyer.orders.none")} hint={t(locale, "buyer.new.title")} />
        ) : (
          <ul className="divide-y divide-line">
            {orders.map((order) => (
              <li key={order.id} className="py-3 first:pt-0 last:pb-0">
                <Link href={`/buyer/orders/${order.id}`} className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-ink">{order.title}</p>
                    <p className="text-sm text-muted">
                      {order.code} · {order.units} {order.unitLabel} · {formatRupeesShort(order.totalPaise)}
                    </p>
                  </div>
                  <Badge tone={order.status === "CLOSED" ? "success" : "info"}>{t(locale, `status.${order.status}`)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Link
        href="/buyer/new"
        className="flex min-h-[56px] items-center justify-center gap-2 rounded-card border-2 border-teal bg-teal px-4 text-lg font-bold text-white"
      >
        <span aria-hidden="true">＋</span>
        {t(locale, "buyer.new.title")}
      </Link>

      <Card
        title="Sample Approvals &amp; Custom Requirements"
        subtitle="Track SHG-voted samples awaiting your review or already approved"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="info">Total Requests: {sampleProposals.length}</Badge>
            <Badge tone="gold">
              Pending Your Review:{" "}
              {sampleProposals.filter((p) =>
                ["SAMPLE_SUBMITTED_TO_BUYER", "BUYER_REVIEW_PENDING"].includes(p.workflowStatus),
              ).length}
            </Badge>
            <Badge tone="success">
              Approved:{" "}
              {sampleProposals.filter((p) => p.workflowStatus === "BUYER_APPROVED").length}
            </Badge>
          </div>
          <Link
            href="/buyer/samples"
            className="inline-flex min-h-[40px] items-center rounded-[8px] border border-teal bg-white px-4 text-xs font-bold text-teal hover:bg-[#eef5f3]"
          >
            Manage Sample Approvals →
          </Link>
        </div>
      </Card>
    </div>
  );
}
