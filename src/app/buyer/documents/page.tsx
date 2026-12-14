import { AudioButton } from "@/components/AudioButton";
import { Card, EmptyState, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { formatRupees } from "@/lib/money";

export default async function BuyerDocumentsPage() {
  const user = await requireRole("BUYER");
  const locale = await getLocale();

  const orders = await db.order.findMany({
    where: { buyerId: user.buyerId ?? "" },
    include: { invoice: true, minutes: true },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">{t(locale, "buyer.documents.title")}</h1>
      {orders.length === 0 ? (
        <EmptyState title={t(locale, "buyer.orders.none")} />
      ) : (
        <Card title={t(locale, "buyer.documents.invoice")}>
          <Table
            columns={[t(locale, "common.name"), t(locale, "buyer.quote.price"), t(locale, "buyer.quote.fee", { pct: 5 }), t(locale, "common.total")]}
          >
            {orders.map((order) => (
              <tr key={order.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2">
                  {order.code}
                  <p className="text-xs text-muted">{order.title}</p>
                </td>
                <td className="px-3 py-2 tabular-nums">{formatRupees(order.invoice?.subtotalPaise ?? 0)}</td>
                <td className="px-3 py-2 tabular-nums">{formatRupees(order.invoice?.feePaise ?? 0)}</td>
                <td className="px-3 py-2 font-semibold tabular-nums">{formatRupees(order.invoice?.totalPaise ?? 0)}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}

      {orders.some((order) => order.minutes.length > 0) ? (
        <Card title={t(locale, "buyer.documents.minutes")}>
          <ul className="space-y-2">
            {orders.flatMap((order) =>
              order.minutes.map((minute) => (
                <li key={minute.id} className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink">
                  <span>
                    <span className="font-semibold">{order.code}:</span> {minute.text}
                  </span>
                  <AudioButton text={minute.text} locale={locale} label={t(locale, "common.speak")} compact />
                </li>
              )),
            )}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
