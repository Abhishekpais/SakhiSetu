import Link from "next/link";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { RecentOrderTracker } from "@/components/RecentOrderTracker";
import { Badge, Card, EmptyState, Money, Stat } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { NEXT_STEP } from "@/lib/types";
import { formatRupeesShort } from "@/lib/money";

export default async function LeaderDashboard({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const [orders, members, handoffs, payouts] = await Promise.all([
    db.order.findMany({
      where: { shgId: user.shgId },
      include: { vote: true, invoice: true },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    db.member.count({ where: { shgId: user.shgId, active: true } }),
    db.handoff.count({ where: { order: { shgId: user.shgId }, status: "ACCEPTED" } }),
    db.payout.count({ where: { order: { shgId: user.shgId }, status: { in: ["CREATED", "PROCESSING"] } } }),
  ]);

  const openOrders = orders.filter((order) => !["CLOSED", "VOTE_REJECTED"].includes(order.status));
  const recentOrder = openOrders[0] ?? orders[0] ?? null;
  const voting = orders.filter((order) => order.status === "VOTING").length;
  const top = openOrders[0];
  // Group money is the order price (materials + labour + transport + margin).
  // The platform fee is never part of what the group receives.
  const paidOutPaise = orders
    .filter((order) => order.status === "CLOSED")
    .reduce((sum, order) => sum + order.pricePaise, 0);
  const payoutDuePaise = orders
    .filter((order) => order.buyerApprovedDeliveryAt && order.status !== "CLOSED")
    .reduce((sum, order) => sum + order.pricePaise, 0);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "leader.dashboard.title")}</h1>
      <p className="text-sm text-muted">{user.displayName}</p>

      <div className="overflow-hidden rounded-[12px] border border-line bg-card shadow-[0_1px_3px_rgba(27,28,25,0.04)]">
        <img
          src="/images/login-hero.jpg"
          alt="SHG workshop team crafting bulk garment orders"
          className="h-40 w-full object-cover sm:h-48"
        />
      </div>

      <NextStepPanel
        locale={locale}
        text={top ? t(locale, NEXT_STEP[top.status as keyof typeof NEXT_STEP]) : t(locale, "nextStep.closedArchive")}
        title={top ? top.title : undefined}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={t(locale, "leader.dashboard.openOrders")} value={openOrders.length} />
        <Stat label={t(locale, "leader.dashboard.votes")} value={voting} />
        <Stat label={t(locale, "leader.dashboard.handoffs")} value={handoffs} />
        <Stat label={t(locale, "leader.dashboard.payouts")} value={payouts} />
        <Stat label={t(locale, "leader.dashboard.members")} value={members} />
      </div>

      <RecentOrderTracker
        locale={locale}
        order={recentOrder}
        href={recentOrder ? `/leader/orders/${recentOrder.id}` : undefined}
      />

      <Card title={t(locale, "nav.leader.orders")}>
        {orders.length === 0 ? (
          <EmptyState title={t(locale, "buyer.orders.none")} />
        ) : (
          <ul className="divide-y divide-line">
            {orders.map((order) => (
              <li key={order.id} className="py-3 first:pt-0 last:pb-0">
                <Link href={`/leader/orders/${order.id}`} className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-ink">{order.title}</p>
                    <p className="text-sm text-muted">
                      {order.code} · {order.units} {order.unitLabel} · {formatRupeesShort(order.totalPaise)}
                    </p>
                  </div>
                  <Badge tone={order.status === "VOTE_PASSED" ? "success" : order.status === "VOTING" ? "gold" : "info"}>
                    {t(locale, `status.${order.status}`)}
                  </Badge>
                </Link>
                <p className="mt-1 text-sm text-muted">
                  <span className="font-semibold text-teal">{t(locale, "leader.order.nextStep")}:</span>{" "}
                  {t(locale, NEXT_STEP[order.status as keyof typeof NEXT_STEP])}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid grid-cols-2 gap-3">
        <Stat label={t(locale, "leader.dashboard.paidOut")} value={<Money paise={paidOutPaise} />} />
        <Stat label={t(locale, "leader.dashboard.payoutDue")} value={<Money paise={payoutDuePaise} />} />
      </div>
    </div>
  );
}
