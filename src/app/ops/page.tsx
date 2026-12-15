import Link from "next/link";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { RecentOrderTracker } from "@/components/RecentOrderTracker";
import { Badge, Card, Stat, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";

export default async function OpsHealthPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;

  const [ordersInFlight, payoutsPending, webhooks, calls, shgs, recent, recentOrder] = await Promise.all([
    db.order.count({ where: { status: { notIn: ["CLOSED", "VOTE_REJECTED", "DRAFT"] } } }),
    db.payout.count({ where: { status: { in: ["CREATED", "PROCESSING", "FAILED"] } } }),
    db.webhookEvent.count(),
    db.pinReset.count(),
    db.shg.count(),
    db.auditLog.findMany({ orderBy: { id: "desc" }, take: 8 }),
    db.order.findFirst({
      where: { status: { not: "DRAFT" } },
      orderBy: { createdAt: "desc" },
      include: { shg: { select: { name: true } } },
    }),
  ]);
  const sampleProposalsCount = await db.sampleProposal.count({
    where: { workflowStatus: { not: "DELIVERED" } },
  });

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.health.title")}</h1>

      <NextStepPanel locale={locale} text={t(locale, "ops.resets.body")} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label={t(locale, "ops.health.orders")} value={ordersInFlight} />
        <Stat label={t(locale, "ops.health.payouts")} value={payoutsPending} />
        <Stat label={t(locale, "ops.health.webhooks")} value={webhooks} />
        <Stat label={t(locale, "ops.health.calls")} value={calls} />
        <Stat label={t(locale, "ops.health.shgs")} value={shgs} />
      </div>

      <RecentOrderTracker
        locale={locale}
        order={recentOrder}
        href="/ops/payments"
        subtitleExtra={recentOrder?.shg.name}
      />

      <Card
        title="Sample Approval &amp; Democratic Voting Audit"
        subtitle="Verify SHG voting gates, sample submissions, and final bulk approvals"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone="info">Active Sample Workflows: {sampleProposalsCount}</Badge>
          <Link
            href="/ops/samples"
            className="inline-flex min-h-[40px] items-center rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
          >
            Open Sample Audit →
          </Link>
        </div>
      </Card>

      <Card title={t(locale, "ops.audit.title")}>
        <Table columns={["#", t(locale, "common.member"), t(locale, "common.status")]}>
          {recent.map((row) => (
            <tr key={row.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 text-sm tabular-nums">{row.id}</td>
              <td className="px-3 py-2 text-sm">{row.actorRole}</td>
              <td className="px-3 py-2 text-sm text-muted">{row.action}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </div>
  );
}
