import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import { reconcileAction } from "@/app/actions/ops";

export default async function OpsPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;

  const [payouts, payments, ledger] = await Promise.all([
    db.payout.findMany({ include: { order: { include: { invoice: true, quote: true } } }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.payment.findMany({ include: { order: true }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.ledgerEvent.findMany({ orderBy: { id: "desc" }, take: 12 }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.payments.title")}</h1>

      <Card title={t(locale, "leader.payouts.title")}>
        <Table columns={[t(locale, "common.name"), t(locale, "common.amount"), t(locale, "common.status"), t(locale, "ops.payments.reconcile")]}>
          {payouts.map((payout) => (
            <tr key={payout.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 text-sm">
                {payout.order.code}
                <p className="text-xs text-muted">{payout.idempotencyKey}</p>
                {payout.order.quote ? (
                  <p className="text-xs text-muted">
                    {`${t(locale, "bill.materials")} ${formatRupees(payout.order.quote.materialPaise)} · ${t(locale, "bill.transport")} ${formatRupees(payout.order.quote.transportPaise)}`}
                  </p>
                ) : null}
                {payout.order.invoice ? (
                  <p className="text-xs text-muted">
                    {`${t(locale, "bill.fee", { pct: payout.order.quote?.feePct ?? 5 })} ${formatRupees(payout.order.invoice.feePaise)} · ${t(locale, "bill.total")} ${formatRupees(payout.order.invoice.totalPaise)}`}
                  </p>
                ) : null}
              </td>
              <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(payout.amountPaise)}</td>
              <td className="px-3 py-2">
                <Badge tone={payout.status === "PAID" ? "success" : payout.status === "FAILED" ? "danger" : "warning"}>
                  {payout.status}
                </Badge>
              </td>
              <td className="px-3 py-2">
                <form action={reconcileAction} className="flex flex-wrap items-center gap-1">
                  <input type="hidden" name="payoutId" value={payout.id} />
                  <input name="providerRef" placeholder="UTR" className="h-10 w-28 rounded-card border-2 border-line px-2 text-sm" />
                  <select name="status" className="h-10 rounded-card border-2 border-line px-2 text-sm" defaultValue="PAID">
                    <option value="PAID">PAID</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                  <button type="submit" className="h-10 rounded-card border-2 border-teal bg-white px-2 text-sm font-semibold text-teal">
                    {t(locale, "ops.payments.reconcile")}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title={t(locale, "buyer.payments.title")}>
        <Table columns={[t(locale, "common.name"), t(locale, "buyer.payments.advance"), t(locale, "common.amount"), t(locale, "common.status")]}>
          {payments.map((payment) => (
            <tr key={payment.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 text-sm">{payment.order.code}</td>
              <td className="px-3 py-2 text-sm">{payment.kind}</td>
              <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(payment.amountPaise)}</td>
              <td className="px-3 py-2 text-sm">
                <Badge tone={payment.status === "PAID" ? "success" : "warning"}>{payment.status}</Badge>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title={t(locale, "member.ledger.title")} subtitle={t(locale, "common.readOnly")}>
        <ul className="space-y-1 text-sm">
          {ledger.map((event) => (
            <li key={event.id} className="flex justify-between gap-2 border-b border-line pb-1 last:border-0">
              <span className="text-muted">{event.kind}</span>
              <span className="tabular-nums">{formatRupees(event.amountPaise)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
