import Link from "next/link";
import { Badge, EmptyState, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { formatRupeesShort } from "@/lib/money";

export default async function BuyerOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ highlight?: string }>;
}) {
  const user = await requireRole("BUYER");
  const locale = await getLocale();
  const sp = await searchParams;
  const highlightId = sp.highlight ?? "";

  const orders = await db.order.findMany({
    where: { buyerId: user.buyerId ?? "" },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">{t(locale, "buyer.orders.title")}</h1>
      {orders.length === 0 ? (
        <EmptyState title={t(locale, "buyer.orders.none")} hint={t(locale, "buyer.new.title")} />
      ) : (
        <Table
          columns={[
            t(locale, "common.name"),
            t(locale, "common.units"),
            t(locale, "common.total"),
            t(locale, "common.status"),
          ]}
        >
          {orders.map((order) => {
            const isHighlighted = highlightId === order.id;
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
                  <Link href={`/buyer/orders/${order.id}`} className="font-semibold text-teal underline">
                    {order.title}
                  </Link>
                </div>
                <p className="text-xs text-muted">{order.code}</p>
              </td>
              <td className="px-3 py-2 text-sm tabular-nums">
                {order.units} {order.unitLabel}
              </td>
              <td className="px-3 py-2 text-sm tabular-nums">{formatRupeesShort(order.totalPaise)}</td>
              <td className="px-3 py-2">
                <Badge tone={order.status === "CLOSED" ? "success" : "info"}>{t(locale, `status.${order.status}`)}</Badge>
              </td>
            </tr>
            );
          })}
        </Table>
      )}
    </div>
  );
}
