import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge, Card, EmptyState, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupeesShort } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import { readGroupStats } from "@/lib/services/groups";

export default async function BuyerGroupPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("BUYER");
  const locale = await getLocale();
  const { id } = await params;

  const stats = (await readGroupStats()).find((group) => group.id === id);
  if (!stats) notFound();

  const orders = await db.order.findMany({
    where: { shgId: id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      code: true,
      title: true,
      status: true,
      units: true,
      unitLabel: true,
      totalPaise: true,
      dueAt: true,
      buyerApprovedDeliveryAt: true,
      buyerRating: true,
    },
  });

  const delivered = orders.filter((order) => order.buyerApprovedDeliveryAt);

  return (
    <div className="space-y-4">
      <div>
        <Link href="/buyer/groups" className="text-sm font-semibold text-teal underline">
          ← {t(locale, "buyer.groups.title")}
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-ink">{stats.name}</h1>
        <p className="text-sm text-muted">
          {stats.code} · {stats.village}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-card border-2 border-line bg-card p-3">
          <p className="text-sm text-muted">{t(locale, "buyer.groups.rating")}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
            {stats.ratingAvg === null ? "—" : `★ ${stats.ratingAvg.toFixed(1)}`}
          </p>
          <p className="text-sm text-muted">
            {stats.ratingCount === 0 ? t(locale, "buyer.groups.none") : `${stats.ratingCount}`}
          </p>
        </div>
        <div className="rounded-card border-2 border-line bg-card p-3">
          <p className="text-sm text-muted">{t(locale, "buyer.groups.years")}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{stats.yearsActive}</p>
          <p className="text-sm text-muted">
            {t(locale, "buyer.groups.members")}: {stats.members}
          </p>
        </div>
        <div className="rounded-card border-2 border-line bg-card p-3">
          <p className="text-sm text-muted">{t(locale, "buyer.groups.delivered")}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{stats.delivered}</p>
          <p className="text-sm text-muted">
            {t(locale, "buyer.groups.orders")}: {stats.orders}
          </p>
        </div>
        <div className="rounded-card border-2 border-line bg-card p-3">
          <p className="text-sm text-muted">{t(locale, "buyer.groups.ontime")}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
            {delivered.length > 0 ? `${stats.onTimePct}%` : "—"}
          </p>
          <p className="text-sm text-muted">
            {stats.onTime}/{delivered.length}
          </p>
        </div>
      </div>

      <Card title={t(locale, "buyer.groups.categories")}>
        <div className="flex flex-wrap gap-2">
          {stats.categories.length === 0 ? (
            <p className="text-sm text-muted">—</p>
          ) : (
            stats.categories.map((category) => (
              <Badge key={category} tone="info">
                {t(locale, `category.${category}`)}
              </Badge>
            ))
          )}
        </div>
      </Card>

      <Card title={t(locale, "buyer.groups.history")}>
        {orders.length === 0 ? (
          <EmptyState title={t(locale, "buyer.groups.noOrders")} />
        ) : (
          <Table
            columns={[
              t(locale, "common.name"),
              t(locale, "common.units"),
              t(locale, "common.total"),
              t(locale, "common.status"),
              t(locale, "buyer.groups.delivery"),
            ]}
          >
            {orders.map((order) => (
              <tr key={order.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  <p className="font-semibold text-ink">{order.title}</p>
                  <p className="text-xs text-muted">{order.code}</p>
                </td>
                <td className="px-3 py-2 text-sm tabular-nums">
                  {order.units} {order.unitLabel}
                </td>
                <td className="px-3 py-2 text-sm tabular-nums">{formatRupeesShort(order.totalPaise)}</td>
                <td className="px-3 py-2">
                  <Badge tone={order.status === "CLOSED" ? "success" : "info"}>{t(locale, `status.${order.status}`)}</Badge>
                </td>
                <td className="px-3 py-2 text-sm text-muted">
                  {order.buyerApprovedDeliveryAt
                    ? `${t(locale, "common.done")} · ${order.dueAt.toLocaleDateString("en-IN")}`
                    : t(locale, "common.pending")}
                  {order.buyerRating ? ` · ★ ${order.buyerRating}` : ""}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Link
        href={`/buyer/new?shgId=${stats.id}`}
        className="flex min-h-[56px] items-center justify-center rounded-card border-2 border-teal bg-teal px-4 text-lg font-bold text-white"
      >
        {t(locale, "buyer.groups.order")} →
      </Link>
    </div>
  );
}
