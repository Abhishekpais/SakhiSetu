import Link from "next/link";
import {
  addBatchAdjustmentAction,
  createPayoutBatchAction,
  finalizePayoutBatchAction,
  recordBatchTransferAction,
  recordExpenseAction,
  reviewTaskUpdateAction,
  saveShgBankAction,
} from "@/app/actions/leader";
import { FinalizeBatchForm } from "@/components/FinalizeBatchForm";
import { FlashNote } from "@/components/FlashNote";
import { PrintReportButton } from "@/components/PrintReportButton";
import { Banner, Badge, Card, EmptyState, Money, Stat, Table, inputClass } from "@/components/ui";
import { formatDateIN, maskBankAccount } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import { evaluatePayoutGate } from "@/lib/services/money";
import { getShgFinancialSummary } from "@/lib/services/finance";
import { getShgAvailableFunds } from "@/lib/services/payout-batches";
import { buildUpiUri, generateUpiQrDataUrl } from "@/lib/upi-qr";

export default async function LeaderPayoutsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [user, locale, sp] = await Promise.all([
    requireRole("LEADER"),
    getLocale(),
    searchParams,
  ]);
  if (!user.shgId) throw new Error("no SHG");

  const [shg, deposits, orders, incomingPayments, availableFundsPaise, batches, disputedEntries, depositSum, finance, expenses] =
    await Promise.all([
      db.shg.findUnique({
        where: { id: user.shgId },
        select: {
          name: true,
          code: true,
          bankName: true,
          bankAccountHolder: true,
          bankAccount: true,
          bankIfsc: true,
          upiId: true,
        },
      }),
      db.shgDeposit.findMany({
        where: { shgId: user.shgId },
        include: { member: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      db.order.findMany({
        where: {
          shgId: user.shgId,
          status: { in: ["DELIVERY_PENDING", "DELIVERED", "PAYOUT_READY", "CLOSED"] },
        },
        include: {
          vote: true,
          payouts: true,
          invoice: true,
          quote: true,
          taskUpdates: { where: { status: "VERIFIED" }, include: { member: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      db.payment.findMany({
        where: { order: { shgId: user.shgId }, status: { in: ["PAID", "CAPTURED"] } },
        include: { order: { select: { code: true, title: true } } },
        orderBy: { createdAt: "desc" },
        take: 10,
      }),
      getShgAvailableFunds(user.shgId),
      db.payoutBatch.findMany({
        where: { shgId: user.shgId },
        include: {
          items: { include: { member: true }, orderBy: { member: { memberNo: "asc" } } },
          adjustments: { include: { member: true }, orderBy: { createdAt: "desc" } },
        },
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
      db.taskUpdate.findMany({
        where: { order: { shgId: user.shgId }, disputeStatus: "OPEN" },
        include: { member: true, order: { select: { code: true, title: true, unitLabel: true } } },
        orderBy: { disputedAt: "desc" },
        take: 10,
      }),
      db.shgDeposit.aggregate({
        where: { shgId: user.shgId },
        _sum: { amountPaise: true },
      }),
      getShgFinancialSummary(user.shgId),
      db.shgExpense.findMany({
        where: { shgId: user.shgId },
        orderBy: { incurredAt: "desc" },
        take: 15,
      }),
    ]);

  const effectiveUpi =
    shg?.upiId?.trim() ||
    `${(shg?.code ?? "shg").toLowerCase().replace(/[^a-z0-9]/g, "")}@upi`;
  const qrDataUrl = await generateUpiQrDataUrl(
    buildUpiUri({
      upiId: effectiveUpi,
      payeeName: shg?.bankAccountHolder || shg?.name || "SakhiSetu SHG",
      note: "SHG Group Savings",
    }),
  );
  const totalAccumulatedPaise = depositSum._sum.amountPaise ?? 0;

  const todayIso = new Date().toISOString().slice(0, 10);
  const monthStartIso = `${todayIso.slice(0, 8)}01`;

  return (
    <div data-sakhi-id="leader-payouts-panel" className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "leader.payouts.title")}</h1>
          <p className="text-sm text-muted">{t(locale, "leader.payouts.checklist")}</p>
          {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
        <Stat label="Available SHG Funds" value={<Money paise={availableFundsPaise} />} />
        {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>

      {disputedEntries.length > 0 ? (
        <Card
          title="Member Work Disputes & Review Queue"
          subtitle="Approve or reject flagged work entries with an explicit reason"
          tone="danger"
        >
          <div className="space-y-3">
            {disputedEntries.map((entry) => (
              <div key={entry.id} className="rounded-[10px] border border-line bg-white p-3.5">
                <p className="font-display font-bold text-ink">
                  {entry.member.name} · {entry.order.code} ({entry.units} {entry.order.unitLabel})
                </p>
                <p className="text-xs text-muted">
                  Logged {formatDateIN(entry.createdAt)} · Locked rate {formatRupees(entry.ratePaise)}/unit
                </p>
                <p className="mt-1 text-sm font-semibold text-warning">
                  Dispute reason: {entry.disputeReason}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <form action={reviewTaskUpdateAction}>
                    <input type="hidden" name="taskUpdateId" value={entry.id} />
                    <input type="hidden" name="decision" value="VERIFIED" />
                    <button
                      type="submit"
                      className="min-h-[36px] rounded-[8px] border border-success bg-success px-3 text-xs font-semibold text-white"
                    >
                      Approve &amp; Resolve
                    </button>
                  </form>
                  <form action={reviewTaskUpdateAction} className="flex flex-wrap gap-2">
                    <input type="hidden" name="taskUpdateId" value={entry.id} />
                    <input type="hidden" name="decision" value="REJECTED" />
                    <input
                      name="reason"
                      required
                      placeholder="Rejection reason"
                      className={`${inputClass} w-48 py-1 text-xs`}
                    />
                    <button
                      type="submit"
                      className="min-h-[36px] rounded-[8px] border border-danger bg-white px-3 text-xs font-semibold text-danger"
                    >
                      Reject Entry
                    </button>
                  </form>
                  {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
            ))}
            {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
        </Card>
      ) : null}

      <Card
        title="Period-Based Payout Batches (Draft → Finalize → Manual Bank Transfer & UTR)"
        subtitle="Creates Draft batches from locked-rate work entries, enforces available funds guardrail, and tracks manual UTRs"
      >
        <form action={createPayoutBatchAction} className="mb-4 grid gap-3 rounded-[10px] border border-line bg-surface-low p-3.5 sm:grid-cols-4">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink">Period Start</span>
            <input name="periodStart" type="date" defaultValue={monthStartIso} required className={inputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink">Period End</span>
            <input name="periodEnd" type="date" defaultValue={todayIso} required className={inputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-ink">Period Label (Optional)</span>
            <input name="periodLabel" placeholder="Dec 2026 Cycle 1" className={inputClass} />
          </label>
          <div className="flex items-end">
            <button
              type="submit"
              className="min-h-[44px] w-full rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white hover:bg-teal-dark"
            >
              Create Draft Batch
            </button>
            {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
        </form>

        {batches.length === 0 ? (
          <p className="text-sm text-muted">No period payout batches created yet.</p>
        ) : (
          <div className="space-y-5">
            {batches.map((batch) => {
              const exceedsFunds = batch.totalNetPaise > availableFundsPaise;
              const isDraft = batch.status === "DRAFT";
              return (
                <div key={batch.id} className="rounded-[12px] border border-line bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-lg font-bold text-ink">{batch.periodLabel}</h3>
                        <Badge tone={isDraft ? "neutral" : "gold"}>
                          {isDraft ? "Calculated (Draft)" : "Finalized (Locked)"}
                        </Badge>
                        {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                      <p className="text-xs text-muted">
                        {formatDateIN(batch.periodStart)} – {formatDateIN(batch.periodEnd)} ·{" "}
                        {batch.finalizedAt ? `Finalized ${formatDateIN(batch.finalizedAt)}` : "Editable draft"}
                      </p>
                      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <PrintReportButton />
                      <a
                        href={`/api/leader/payout-report?batchId=${batch.id}`}
                        className="inline-flex min-h-[40px] items-center rounded-[8px] border border-teal bg-white px-3.5 text-sm font-semibold text-teal hover:bg-surface-low print:hidden"
                      >
                        Download CSV Report
                      </a>
                      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                    {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>

                  {isDraft && exceedsFunds ? (
                    <div className="mt-3">
                      <Banner tone="danger" title="Available Funds Guardrail Warning">
                        Batch net payout ({formatRupees(batch.totalNetPaise)}) exceeds available SHG funds (
                        {formatRupees(availableFundsPaise)}). Record incoming buyer payments or deposits before
                        finalizing.
                      </Banner>
                      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                  ) : null}

                  <div className="mt-3">
                    <Table
                      columns={[
                        "Member",
                        "Account",
                        "Units",
                        "Gross",
                        "Adjustments",
                        "Net Payout",
                        "Transfer Status & UTR",
                      ]}
                    >
                      {batch.items.map((item) => (
                        <tr key={item.id}>
                          <td className="px-4 py-2 text-sm font-semibold text-ink">{item.member.name}</td>
                          <td className="font-mono px-4 py-2 text-xs text-muted">
                            {maskBankAccount(shg?.bankAccount)}
                          </td>
                          <td className="px-4 py-2 text-sm tabular-nums">{item.units}</td>
                          <td className="px-4 py-2 text-sm tabular-nums">
                            <Money paise={item.grossPaise} bold={false} />
                          </td>
                          <td className="px-4 py-2 text-sm tabular-nums">
                            <Money paise={item.adjustmentPaise} bold={false} />
                          </td>
                          <td className="px-4 py-2 text-sm font-bold tabular-nums text-teal">
                            <Money paise={item.netPaise} />
                          </td>
                          <td className="px-4 py-2 text-xs">
                            {isDraft ? (
                              <Badge tone="neutral">Calculated</Badge>
                            ) : item.transferStatus === "PAID" ? (
                              <div>
                                <Badge tone="success">Paid</Badge>
                                <p className="mt-1 font-mono text-[11px] text-muted">
                                  UTR: {item.utr} · {formatDateIN(item.paidAt)}
                                </p>
                                {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                            ) : (
                              <div className="space-y-1.5">
                                <Badge tone={item.transferStatus === "FAILED" ? "danger" : "warning"}>
                                  {item.transferStatus === "FAILED" ? `Failed: ${item.failureReason}` : "Pending UTR"}
                                </Badge>
                                <form action={recordBatchTransferAction} className="flex flex-wrap gap-1.5 print:hidden">
                                  <input type="hidden" name="itemId" value={item.id} />
                                  <input type="hidden" name="status" value="PAID" />
                                  <input
                                    name="utr"
                                    required
                                    placeholder="UTR ref"
                                    className={`${inputClass} w-28 py-1 text-xs`}
                                  />
                                  <input
                                    name="paidAt"
                                    type="date"
                                    defaultValue={todayIso}
                                    className={`${inputClass} w-32 py-1 text-xs`}
                                  />
                                  <button
                                    type="submit"
                                    className="rounded-[6px] border border-teal bg-teal px-2.5 py-1 text-xs font-semibold text-white"
                                  >
                                    Mark Paid
                                  </button>
                                </form>
                                {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </Table>
                    {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>

                  {batch.adjustments.length > 0 ? (
                    <div className="mt-3 rounded-[8px] border border-line bg-surface-low p-3 text-xs">
                      <p className="font-semibold text-ink">Explicit Adjustments Log:</p>
                      <ul className="mt-1 space-y-1 text-muted">
                        {batch.adjustments.map((adj) => (
                          <li key={adj.id}>
                            {formatDateIN(adj.createdAt)} · <strong>{adj.member.name}</strong>:{" "}
                            {adj.amountPaise >= 0 ? "+" : ""}
                            {formatRupees(adj.amountPaise)} — {adj.reason}
                          </li>
                        ))}
                      </ul>
                      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                  ) : null}

                  {isDraft ? (
                    <div className="mt-3 space-y-3 print:hidden">
                      <form action={addBatchAdjustmentAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="batchId" value={batch.id} />
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-ink">Member</span>
                          <select name="memberId" className={`${inputClass} py-1.5 text-xs`}>
                            {batch.items.map((item) => (
                              <option key={item.memberId} value={item.memberId}>
                                {item.member.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="mb-1 block text-xs font-semibold text-ink">Adjustment (₹ +/-)</span>
                          <input
                            name="amount"
                            required
                            placeholder="-50 or 100"
                            className={`${inputClass} w-28 py-1.5 text-xs`}
                          />
                        </label>
                        <label className="block flex-1 min-w-[180px]">
                          <span className="mb-1 block text-xs font-semibold text-ink">Explicit Reason (Required)</span>
                          <input
                            name="reason"
                            required
                            placeholder="Material advance recovery / bonus"
                            className={`${inputClass} py-1.5 text-xs`}
                          />
                        </label>
                        <button
                          type="submit"
                          className="min-h-[36px] rounded-[8px] border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-surface-low"
                        >
                          Add Adjustment
                        </button>
                      </form>

                      <FinalizeBatchForm
                        batchId={batch.id}
                        periodLabel={batch.periodLabel}
                        exceedsFunds={exceedsFunds}
                        action={finalizePayoutBatchAction}
                      />
                      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                  ) : null}
                  {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
              );
            })}
            {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
        )}
      </Card>

      <Card
        title="SHG Bank Account & Member Deposit QR"
        subtitle={`Members can scan this QR or transfer to accumulate money into ${shg?.name ?? "the SHG"} bank account (Pool: ${formatRupees(totalAccumulatedPaise)})`}
      >
        <div className="grid gap-5 md:grid-cols-[1fr_220px]">
          <form
            key={`${shg?.bankAccount ?? ""}-${shg?.bankIfsc ?? ""}-${shg?.upiId ?? ""}`}
            action={saveShgBankAction}
            className="space-y-3"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Account Holder Name</span>
                <input
                  name="bankAccountHolder"
                  defaultValue={shg?.bankAccountHolder || shg?.name || ""}
                  placeholder="Shakti Mahila Sangha"
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Bank Name</span>
                <input
                  name="bankName"
                  defaultValue={shg?.bankName || ""}
                  placeholder="State Bank of India"
                  className={inputClass}
                />
              </label>
              {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Account Number</span>
                <input
                  name="bankAccount"
                  required
                  defaultValue={shg?.bankAccount || ""}
                  placeholder="123456789012"
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">IFSC Code</span>
                <input
                  name="bankIfsc"
                  required
                  defaultValue={shg?.bankIfsc || ""}
                  placeholder="SBIN0001234"
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">SHG UPI ID (for QR)</span>
                <input
                  name="upiId"
                  defaultValue={shg?.upiId || effectiveUpi}
                  placeholder="shaktishg@okaxis"
                  className={inputClass}
                />
              </label>
              {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
            <button
              type="submit"
              className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-dark"
            >
              Save SHG Bank &amp; QR Details
            </button>
          </form>

          <div className="flex flex-col items-center justify-center rounded-[12px] border border-line bg-surface-low p-3 text-center">
            <img
              src={qrDataUrl}
              alt="SHG Member Deposit UPI QR"
              className="h-40 w-40 rounded-[8px] border border-line bg-white"
            />
            <p className="mt-2 font-mono text-xs font-semibold text-teal">{effectiveUpi}</p>
            <p className="text-xs text-muted">Shared with all members</p>
            {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
          {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>

        {deposits.length > 0 ? (
          <div className="mt-4">
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
              Recent Member Deposits ({formatRupees(totalAccumulatedPaise)} total)
            </p>
            <Table columns={["Member", "Method", "Reference", "Amount", "Date"]}>
              {deposits.map((dep) => (
                <tr key={dep.id}>
                  <td className="px-4 py-2 text-sm font-medium text-ink">{dep.member.name}</td>
                  <td className="px-4 py-2 text-xs">
                    <Badge tone="info">{dep.method}</Badge>
                  </td>
                  <td className="font-mono px-4 py-2 text-xs text-muted">{dep.reference}</td>
                  <td className="px-4 py-2 text-sm font-bold tabular-nums text-teal">
                    <Money paise={dep.amountPaise} />
                  </td>
                  <td className="px-4 py-2 text-xs text-muted">{formatDateIN(dep.createdAt)}</td>
                </tr>
              ))}
            </Table>
            {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
        ) : null}
      </Card>

      <Card
        title="Payment Receiver (Incoming Buyer Escrow)"
        subtitle="Captured buyer advances & final invoice settlements"
      >
        {incomingPayments.length === 0 ? (
          <p className="text-sm text-muted">No captured buyer payments yet.</p>
        ) : (
          <Table columns={["Order", "Stage", "Amount", "Received"]}>
            {incomingPayments.map((pay) => (
              <tr key={pay.id}>
                <td className="px-4 py-2.5 text-sm font-semibold text-ink">
                  {pay.order.code} · {pay.order.title}
                </td>
                <td className="px-4 py-2.5 text-sm">
                  <Badge tone="success">{pay.kind}</Badge>
                </td>
                <td className="px-4 py-2.5 text-sm tabular-nums">
                  <Money paise={pay.amountPaise} />
                </td>
                <td className="px-4 py-2.5 text-xs text-muted">{formatDateIN(pay.createdAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {orders.length === 0 ? (
        <EmptyState title={t(locale, "common.empty")} hint={t(locale, "nextStep.awaitBuyerDelivery")} />
      ) : (
        <div className="space-y-4">
          {orders.map((order) => {
            const gate = evaluatePayoutGate({
              voteStatus: order.vote?.status ?? null,
              buyerApprovedDeliveryAt: order.buyerApprovedDeliveryAt,
              pinVerified: true,
            });

            const byMember = new Map<string, { name: string; phoneMasked: string; units: number }>();
            let totalVerified = 0;
            for (const u of order.taskUpdates) {
              totalVerified += u.units;
              const prev = byMember.get(u.memberId);
              if (prev) {
                prev.units += u.units;
              } else {
                byMember.set(u.memberId, {
                  name: u.member.name,
                  phoneMasked: u.member.phoneMasked,
                  units: u.units,
                });
              }
            }
            const labourPoolPaise = order.quote?.labourPaise ?? order.pricePaise;
            const splits = Array.from(byMember.entries()).map(([memberId, info]) => ({
              memberId,
              ...info,
              sharePaise:
                totalVerified > 0
                  ? Math.round((labourPoolPaise * info.units) / totalVerified)
                  : 0,
            }));

            return (
              <Card key={order.id} title={order.title} subtitle={`${order.code} · ${t(locale, `status.${order.status}`)}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-lg">
                    <Money paise={order.pricePaise} />
                  </span>
                  <Badge tone={gate.blockers.length === 0 ? "success" : "warning"}>
                    {gate.blockers.length === 0 ? t(locale, "leader.payouts.run") : t(locale, "common.pending")}
                  </Badge>
                  {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                <ul className="mt-2 text-sm text-muted">
                  <li>
                    {gate.votePassed ? "✔" : "✕"} {t(locale, "leader.payouts.vote")}
                  </li>
                  <li>
                    {gate.deliveryApproved ? "✔" : "✕"} {t(locale, "leader.payouts.delivery")}
                  </li>
                  {order.payouts[0] ? <li>{`${order.payouts[0].status} · ${order.payouts[0].attempts}×`}</li> : null}
                </ul>

                {splits.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                      Order Share Breakdown ({totalVerified} verified units)
                    </p>
                    <Table columns={["Member", "Account / Phone", "Verified Units", "Calculated Share"]}>
                      {splits.map((row) => (
                        <tr key={row.memberId}>
                          <td className="px-4 py-2 text-sm font-medium text-ink">{row.name}</td>
                          <td className="font-mono px-4 py-2 text-xs text-muted">{row.phoneMasked}</td>
                          <td className="px-4 py-2 text-sm tabular-nums">{row.units}</td>
                          <td className="px-4 py-2 text-sm font-bold tabular-nums text-teal">
                            {formatRupees(row.sharePaise)}
                          </td>
                        </tr>
                      ))}
                    </Table>
                    {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
                ) : null}

                <Link href={`/leader/orders/${order.id}`} className="mt-3 inline-block font-semibold text-teal underline">
                  {t(locale, "leader.order.title")} →
                </Link>
              </Card>
            );
          })}
          {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
      )}
      {/* Financial Transparency: Income & Expenditure + Monthly P&L */}
      <Card
        title="Income, Expenditure &amp; Profit / Loss Report"
        subtitle="Transparent breakdown of group sales, raw material costs, labour costs, expenses, and monthly P&amp;L"
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat label="Total Sales" value={<Money paise={finance.totalSalesPaise} />} />
          <Stat label="Received Payments" value={<Money paise={finance.receivedPaymentsPaise} />} />
          <Stat label="Raw Material Cost" value={<Money paise={finance.rawMaterialCostPaise} />} />
          <Stat label="Labour Cost" value={<Money paise={finance.labourCostPaise} />} />
          <Stat label="Est. Net Profit" value={<Money paise={finance.netProfitPaise} />} />
        </div>

        <form action={recordExpenseAction} className="mt-4 grid gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 sm:grid-cols-5">
          <select name="category" aria-label="Expense category" className={inputClass}>
            <option value="RAW_MATERIAL">Raw Material</option>
            <option value="LABOUR">Labour</option>
            <option value="PACKAGING">Packaging</option>
            <option value="TRANSPORT">Transport</option>
            <option value="UTILITIES">Utilities</option>
            <option value="OTHER">Other</option>
          </select>
          <input
            name="description"
            required
            placeholder="Expense description (e.g. Cotton yarn 50kg)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="amount"
            type="number"
            min="1"
            step="0.01"
            required
            placeholder="Amount (₹)"
            className={inputClass}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-3 text-sm font-bold text-white hover:bg-teal-dark"
          >
            + Record Expense
          </button>
        </form>

        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Monthly Financial Report (Last 6 Months)
            </p>
            <Table columns={["Month", "Orders", "Revenue", "Expenses", "Est. Profit"]}>
              {finance.monthlySeries.map((pt) => (
                <tr key={pt.monthKey} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 text-sm font-semibold text-ink">{pt.label}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{pt.orderCount}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.revenuePaise)}</td>
                  <td className="px-3 py-2 text-sm tabular-nums">{formatRupees(pt.expensePaise)}</td>
                  <td className="px-3 py-2 text-sm font-bold tabular-nums text-teal">
                    {formatRupees(pt.profitPaise)}
                  </td>
                </tr>
              ))}
            </Table>
          </div>

          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Recorded Expenses
            </p>
            {expenses.length === 0 ? (
              <p className="text-sm text-muted">No expenses recorded yet.</p>
            ) : (
              <Table columns={["Date", "Category", "Description", "Amount"]}>
                {expenses.map((exp) => (
                  <tr key={exp.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 text-xs text-muted">{formatDateIN(exp.incurredAt)}</td>
                    <td className="px-3 py-2 text-xs font-semibold text-ink">
                      {exp.category.replace("_", " ")}
                    </td>
                    <td className="px-3 py-2 text-xs text-ink">{exp.description}</td>
                    <td className="px-3 py-2 text-xs font-bold tabular-nums text-danger">
                      {formatRupees(exp.amountPaise)}
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
