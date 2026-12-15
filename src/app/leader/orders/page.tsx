import Link from "next/link";
import { sendSampleAction } from "@/app/actions/leader";
import { Badge, Card, EmptyState, Table } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { formatRupeesShort } from "@/lib/money";
import { NEXT_STEP } from "@/lib/types";

export default async function LeaderOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  const highlightId = sp.highlight ?? "";
  if (!user.shgId) throw new Error("no SHG");

  const orders = await db.order.findMany({
    where: { shgId: user.shgId },
    include: {
      buyer: true,
      taskUpdates: { where: { status: "VERIFIED" }, select: { units: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  const now = new Date();

  const openOrders = orders.filter((order) =>
    ["DRAFT", "SAMPLE_PENDING", "VOTING", "VOTE_PASSED"].includes(order.status),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "nav.leader.orders")}</h1>
        <Link
          href="/leader/new"
          data-sakhi-id="leader-create-order-btn"
          className="inline-flex min-h-[44px] items-center rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark"
        >
          + {t(locale, "buyer.new.create")}
        </Link>
      </div>

      {openOrders.length > 0 ? (
        <Card
          title="Open Orders (Ready for Review & Auto-Allocation)"
          subtitle={`${openOrders.length} order(s) awaiting sample, vote, or member allocation`}
          tone="today"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {openOrders.map((order) => {
              const isHighlighted = highlightId === order.id;
              return (
              <div
                key={order.id}
                className={`rounded-[10px] border p-3.5 transition-colors hover:border-teal ${
                  isHighlighted
                    ? "border-2 border-teal bg-gold-soft/50 ring-4 ring-marigold"
                    : "border-line bg-card"
                }`}
              >
                {isHighlighted ? (
                  <p className="mb-1.5 inline-block rounded-full bg-teal px-2.5 py-0.5 text-[11px] font-bold text-white">
                    ✨ Highlighted by Sakhi
                  </p>
                ) : null}
                <Link href={`/leader/orders/${order.id}`} className="block">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display font-bold text-ink">{order.title}</p>
                      <p className="font-mono text-xs text-muted">
                        {order.code} · {order.buyer.org}
                      </p>
                    </div>
                    <Badge tone="gold">{t(locale, `status.${order.status}`)}</Badge>
                  </div>
                  <p className="mt-2 text-sm tabular-nums text-ink">
                    {order.units} {order.unitLabel} · {formatRupeesShort(order.totalPaise)}
                  </p>
                </Link>
                {order.status === "SAMPLE_PENDING" ? (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5">
                    <Badge tone={order.sampleStatus === "SENT" ? "gold" : order.sampleStatus === "REJECTED" ? "danger" : "neutral"}>
                      {order.sampleStatus === "SENT"
                        ? t(locale, "leader.sample.waiting")
                        : order.sampleStatus === "REJECTED"
                          ? t(locale, "leader.sample.rejected")
                          : t(locale, "leader.sample.notSent")}
                    </Badge>
                    <form action={sendSampleAction}>
                      <input type="hidden" name="orderId" value={order.id} />
                      <button
                        type="submit"
                        className={
                          order.sampleStatus === "SENT"
                            ? "min-h-[40px] rounded-[8px] border border-teal bg-white px-3 text-xs font-bold text-teal hover:bg-[#eef5f3]"
                            : "min-h-[40px] rounded-[8px] border border-teal bg-teal px-3 text-xs font-bold text-white"
                        }
                      >
                        {t(locale, "leader.sample.send")}
                      </button>
                    </form>
                  </div>
                ) : null}
              </div>
              );
            })}
          </div>
        </Card>
      ) : null}
      {orders.length === 0 ? (
        <EmptyState title={t(locale, "buyer.orders.none")} />
      ) : (
        <Table
          columns={[
            t(locale, "common.name"),
            t(locale, "common.buyer"),
            "Progress & Due",
            t(locale, "common.total"),
            t(locale, "common.status"),
            t(locale, "leader.order.nextStep"),
          ]}
        >
          {orders.map((order) => {
            const isHighlighted = highlightId === order.id;
            const completed = order.taskUpdates.reduce((s, u) => s + u.units, 0);
            const pct = Math.min(100, Math.round((completed / Math.max(1, order.units)) * 100));
            const isOverdue =
              !["DELIVERED", "PAYOUT_READY", "CLOSED", "VOTE_REJECTED"].includes(order.status) &&
              order.dueAt < now;
            return (
            <tr
              key={order.id}
              className={`border-b border-line last:border-0 ${isHighlighted ? "bg-gold-soft/60 font-semibold" : ""}`}
            >
              <td className="px-3 py-2">
                {isHighlighted ? (
                  <span className="mb-1 inline-block rounded-full bg-teal px-2 py-0.5 text-[10px] font-bold text-white">
                    ✨ Highlighted
                  </span>
                ) : null}
                <div>
                  <Link href={`/leader/orders/${order.id}`} className="font-semibold text-teal underline">
                    {order.title}
                  </Link>
                </div>
                <p className="text-xs text-muted">{order.code}</p>
              </td>
              <td className="px-3 py-2 text-sm">{order.buyer.org}</td>
              <td className="px-3 py-2 text-sm tabular-nums">
                <p className="font-semibold text-ink">
                  {completed}/{order.units} {order.unitLabel} ({pct}%)
                </p>
                <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-surface-variant">
                  <div className="h-full rounded-full bg-teal" style={{ width: `${pct}%` }} />
                </div>
                <p className={`mt-1 text-xs ${isOverdue ? "font-bold text-danger" : "text-muted"}`}>
                  Due {formatDateIN(order.dueAt)} {isOverdue ? "· Overdue" : ""}
                </p>
              </td>
              <td className="px-3 py-2 text-sm tabular-nums">{formatRupeesShort(order.totalPaise)}</td>
              <td className="px-3 py-2">
                <Badge tone={order.status === "CLOSED" ? "success" : order.status === "VOTE_REJECTED" ? "danger" : "info"}>
                  {t(locale, `status.${order.status}`)}
                </Badge>
              </td>
              <td className="px-3 py-2 text-sm text-muted">{t(locale, NEXT_STEP[order.status as keyof typeof NEXT_STEP])}</td>
            </tr>
            );
          })}
        </Table>
      )}
      <Card tone="plain">
        <p className="text-sm text-muted">{t(locale, "leader.order.undo")} — 10 min</p>
      </Card>
    </div>
  );
}
