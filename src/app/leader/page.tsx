import Link from "next/link";
import { updateEnquiryStatusAction } from "@/app/actions/leader";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { RecentOrderTracker } from "@/components/RecentOrderTracker";
import { Badge, Card, EmptyState, Money, Stat } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { getShgFinancialSummary } from "@/lib/services/finance";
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

  const [orders, members, handoffs, payouts, enquiries, opportunities] = await Promise.all([
    db.order.findMany({
      where: { shgId: user.shgId },
      include: { vote: true, invoice: true, taskUpdates: { where: { status: "VERIFIED" }, select: { units: true } } },
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    db.member.count({ where: { shgId: user.shgId, active: true } }),
    db.handoff.count({ where: { order: { shgId: user.shgId }, status: "ACCEPTED" } }),
    db.payout.count({ where: { order: { shgId: user.shgId }, status: { in: ["CREATED", "PROCESSING"] } } }),
    db.bulkEnquiry.findMany({
      where: { shgId: user.shgId, status: { in: ["NEW", "QUOTED"] } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    db.opportunity.findMany({
      where: { active: true, OR: [{ shgId: null }, { shgId: user.shgId }] },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
  ]);
  const finance = await getShgFinancialSummary(user.shgId);
  const sampleProposals = await db.sampleProposal.findMany({
    where: { shgId: user.shgId, workflowStatus: { not: "DELIVERED" } },
    orderBy: { updatedAt: "desc" },
    take: 5,
  });

  const maxChartPaise = Math.max(
    1,
    ...finance.monthlySeries.map((pt) => Math.max(pt.revenuePaise, pt.profitPaise, 0)),
  );
  const now = new Date();
  const overdueOrders = orders.filter(
    (o) => !["DELIVERED", "PAYOUT_READY", "CLOSED", "VOTE_REJECTED"].includes(o.status) && o.dueAt < now,
  );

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

      {/* Sample Approval & Voting Workflow Summary */}
      <Card
        title="Sample Approval &amp; Democratic Voting"
        subtitle="Pending SHG votes, sample preparation tasks, buyer feedback, and bulk approvals"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <Badge tone="gold">
              Active Proposals: {sampleProposals.length}
            </Badge>
            <Badge tone="info">
              Voting:{" "}
              {sampleProposals.filter((p) =>
                ["VOTING_IN_PROGRESS", "FINAL_SHG_APPROVAL_PENDING"].includes(p.workflowStatus),
              ).length}
            </Badge>
            <Badge tone="warning">
              Modifications Requested:{" "}
              {sampleProposals.filter((p) => p.workflowStatus === "MODIFICATION_REQUESTED").length}
            </Badge>
          </div>
          <Link
            href="/leader/samples"
            className="inline-flex min-h-[40px] items-center rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
          >
            Open Sample &amp; Voting Workflow →
          </Link>
        </div>
      </Card>

      {/* SHG Performance Dashboard */}
      <Card
        title="SHG Performance & Financial Overview"
        subtitle="Real-time revenue, profit, pending payments, and monthly business growth"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Total Orders" value={finance.totalOrders} note={`${finance.completedOrders} completed`} />
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat
            label="This Month Revenue"
            value={<Money paise={finance.monthlyRevenuePaise} />}
            note={
              finance.growthPct !== null
                ? `${finance.growthPct >= 0 ? "+" : ""}${finance.growthPct}% vs last month`
                : undefined
            }
          />
          <Stat label="Estimated Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div className="rounded-[10px] border border-line bg-surface-low/50 p-3.5">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Business Growth (Last 6 Months)
            </p>
            <div className="grid grid-cols-6 items-end gap-2 pt-2" style={{ minHeight: "140px" }}>
              {finance.monthlySeries.map((pt) => {
                const revH = Math.max(6, Math.round((pt.revenuePaise / maxChartPaise) * 96));
                const profH = Math.max(
                  4,
                  Math.round((Math.max(0, pt.profitPaise) / maxChartPaise) * 96),
                );
                return (
                  <div key={pt.monthKey} className="flex flex-col items-center gap-1">
                    <div className="flex h-24 items-end gap-1">
                      <div
                        title={`Revenue: ${formatRupeesShort(pt.revenuePaise)}`}
                        className="w-3 rounded-t bg-teal"
                        style={{ height: `${revH}px` }}
                      />
                      <div
                        title={`Profit: ${formatRupeesShort(pt.profitPaise)}`}
                        className="w-3 rounded-t bg-gold"
                        style={{ height: `${profH}px` }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-muted">{pt.label}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex items-center gap-4 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-teal" /> Revenue
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-gold" /> Est. Profit
              </span>
            </div>
          </div>

          <div className="rounded-[10px] border border-line bg-surface-low/50 p-3.5">
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Member-wise Work &amp; Earnings Contribution
            </p>
            {finance.memberContributions.length === 0 ? (
              <p className="text-sm text-muted">No verified member contributions recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {finance.memberContributions.slice(0, 5).map((m) => (
                  <li key={m.memberId} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-ink">
                        {m.name} ({m.verifiedUnits} units)
                      </span>
                      <span className="tabular-nums text-muted">
                        {formatRupeesShort(m.earnedPaise)} · {m.sharePct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-variant">
                      <div className="h-full rounded-full bg-teal" style={{ width: `${m.sharePct}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Card>

      {/* Business Opportunity & Operational Alerts */}
      <Card
        title="Business Opportunities &amp; Alerts"
        subtitle="New buyer enquiries, pending payments, overdue orders, and curated SHG opportunities"
      >
        <div className="space-y-3">
          {overdueOrders.length > 0 ? (
            <div className="rounded-[10px] border border-danger/30 bg-[#fdf3f2] p-3 text-sm">
              <p className="font-bold text-danger">
                ⚠ {overdueOrders.length} overdue order(s) past expected delivery date
              </p>
              <ul className="mt-1 space-y-1 text-xs text-ink">
                {overdueOrders.map((o) => (
                  <li key={o.id}>
                    <Link href={`/leader/orders/${o.id}`} className="underline">
                      {o.code} — {o.title} (due {formatDateIN(o.dueAt)})
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {finance.pendingBuyerPaymentsPaise > 0 ? (
            <div className="rounded-[10px] border border-gold/40 bg-[#fdf8ed] p-3 text-sm text-ink">
              <span className="font-bold">Pending Buyer Payments:</span>{" "}
              {formatRupeesShort(finance.pendingBuyerPaymentsPaise)} awaiting collection across active invoices.
            </div>
          ) : null}

          {enquiries.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-muted">
                New Buyer Bulk Enquiries ({enquiries.length})
              </p>
              {enquiries.map((enq) => (
                <div
                  key={enq.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-white p-3"
                >
                  <div>
                    <p className="font-semibold text-ink">
                      {enq.title} · {enq.quantity} units
                    </p>
                    <p className="text-xs text-muted">
                      From {enq.buyerName} ({enq.buyerContact})
                      {enq.targetPricePaise ? ` · Target ${formatRupeesShort(enq.targetPricePaise)}/unit` : ""}
                    </p>
                    {enq.notes ? <p className="mt-0.5 text-xs text-muted">{enq.notes}</p> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={enq.status === "NEW" ? "gold" : "info"}>{enq.status}</Badge>
                    <form action={updateEnquiryStatusAction} className="inline-flex gap-1">
                      <input type="hidden" name="enquiryId" value={enq.id} />
                      <input type="hidden" name="status" value="QUOTED" />
                      <button
                        type="submit"
                        className="rounded-[8px] border border-teal px-2.5 py-1 text-xs font-semibold text-teal hover:bg-[#eef5f3]"
                      >
                        Mark Quoted
                      </button>
                    </form>
                    <Link
                      href="/leader/new"
                      className="rounded-[8px] bg-teal px-2.5 py-1 text-xs font-semibold text-white"
                    >
                      Create Order
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {opportunities.length > 0 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wide text-muted">
                Exhibitions, Tenders &amp; Training Programmes
              </p>
              <div className="grid gap-2 md:grid-cols-2">
                {opportunities.map((opp) => (
                  <div key={opp.id} className="rounded-[10px] border border-line bg-white p-3">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Badge tone="info">{opp.kind.replace("_", " ")}</Badge>
                      {opp.isSample ? <Badge tone="neutral">Sample Opportunity</Badge> : null}
                    </div>
                    <p className="mt-1.5 font-semibold text-ink">{opp.title}</p>
                    <p className="text-xs text-muted">
                      {opp.organizer}
                      {opp.location ? ` · ${opp.location}` : ""}
                      {opp.deadlineAt ? ` · Deadline ${formatDateIN(opp.deadlineAt)}` : ""}
                    </p>
                    <p className="mt-1 text-xs text-ink">{opp.summary}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  );
}
