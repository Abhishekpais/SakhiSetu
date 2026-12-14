import { notFound } from "next/navigation";
import { recordShgDepositAction } from "@/app/actions/member";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { MemberDepositPanel } from "@/components/MemberDepositPanel";
import { Badge, Card, EmptyState, Money, Stat, Table } from "@/components/ui";
import { formatDateIN, maskBankAccount } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees, speakAmount } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import { buildUpiUri, generateUpiQrDataUrl } from "@/lib/upi-qr";

export default async function MemberPayPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  const member = await db.member.findUnique({
    where: { userId: user.id },
    include: { shg: true },
  });
  if (!member) notFound();

  const [slips, activeUpdates, allShgDeposits, myDeposits, batchItems] = await Promise.all([
    db.paySlip.findMany({
      where: { memberId: member.id },
      include: { order: true },
      orderBy: { createdAt: "desc" },
    }),
    db.taskUpdate.findMany({
      where: {
        memberId: member.id,
        status: { in: ["VERIFIED", "PENDING_QC"] },
        order: { status: { in: ["IN_PRODUCTION", "DELIVERY_PENDING"] } },
      },
      include: { order: { include: { quote: true } } },
    }),
    db.shgDeposit.aggregate({
      where: { shgId: member.shgId },
      _sum: { amountPaise: true },
    }),
    db.shgDeposit.findMany({
      where: { memberId: member.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    db.payoutBatchItem.findMany({
      where: { memberId: member.id },
      include: { batch: true },
      orderBy: { batch: { createdAt: "desc" } },
      take: 12,
    }),
  ]);

  const paid = slips.filter((slip) => slip.status === "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0);
  const pendingSlips = slips.filter((slip) => slip.status !== "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0);
  const activeEarned = activeUpdates.reduce((sum, row) => {
    const rate = row.ratePaise > 0 ? row.ratePaise : Math.floor((row.order.quote?.labourPaise ?? 0) / Math.max(1, row.order.units));
    return sum + row.units * rate;
  }, 0);
  const pending = pendingSlips + activeEarned;
  const total = paid + pending;
  const barWidth = total === 0 ? 0 : Math.round((paid / total) * 100);

  const effectiveUpi =
    member.shg.upiId.trim() ||
    `${member.shg.code.toLowerCase().replace(/[^a-z0-9]/g, "")}@upi`;
  const initialQr = await generateUpiQrDataUrl(
    buildUpiUri({
      upiId: effectiveUpi,
      payeeName: member.shg.bankAccountHolder || member.shg.name,
      amountRupees: 500,
    }),
  );
  const poolTotalPaise = allShgDeposits._sum.amountPaise ?? 0;

  return (
    <div data-sakhi-id="member-pay-panel" className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "member.pay.title")}</h1>

      <div className="grid grid-cols-2 gap-3">
        <Stat label={t(locale, "member.pay.paid")} value={<Money paise={paid} />} />
        <Stat label={t(locale, "member.pay.estimated")} value={<Money paise={pending} />} note={speakAmount(pending, locale)} />
      </div>

      <div className="rounded-[12px] border border-line bg-card p-4 shadow-[0_1px_3px_rgba(27,28,25,0.04)]">
        <div
          role="img"
          aria-label={`${t(locale, "member.pay.paid")}: ${formatRupees(paid)} ${t(locale, "common.of")} ${formatRupees(total)}`}
          className="h-6 w-full overflow-hidden rounded-full border border-line bg-surface-low"
        >
          <div className="h-full bg-success" style={{ width: `${barWidth}%` }} />
        </div>
        <div className="mt-2 flex items-center justify-between text-sm text-muted">
          <span>{formatRupees(paid)}</span>
          <span>{formatRupees(total)}</span>
        </div>
        <div className="mt-3">
          <AudioButton
            text={`${t(locale, "member.pay.paid")} ${speakAmount(paid, locale)}. ${t(locale, "member.pay.estimated")} ${speakAmount(pending, locale)}.`}
            locale={locale}
            label={t(locale, "common.speak")}
          />
        </div>
      </div>

      <Card
        title="My Payout Batches & UTR Receipts"
        subtitle="Strict status separation: Calculated (Draft) → Finalized (Pending Transfer) → Paid (UTR recorded)"
      >
        {batchItems.length === 0 ? (
          <p className="text-sm text-muted">No period payout batches created yet.</p>
        ) : (
          <Table columns={["Period", "Units", "Gross", "Adj.", "Net Payout", "Status", "UTR / Paid Date"]}>
            {batchItems.map((item) => {
              const statusLabel =
                item.batch.status === "DRAFT"
                  ? "Calculated (Draft)"
                  : item.transferStatus === "PAID"
                    ? "Paid"
                    : item.transferStatus === "FAILED"
                      ? "Failed"
                      : "Finalized (Pending Transfer)";
              const tone =
                item.transferStatus === "PAID"
                  ? "success"
                  : item.transferStatus === "FAILED"
                    ? "danger"
                    : item.batch.status === "FINALIZED"
                      ? "gold"
                      : "neutral";
              return (
                <tr key={item.id}>
                  <td className="px-4 py-2 text-sm font-semibold text-ink">{item.batch.periodLabel}</td>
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
                    <Badge tone={tone}>{statusLabel}</Badge>
                  </td>
                  <td className="font-mono px-4 py-2 text-xs text-muted">
                    {item.transferStatus === "PAID"
                      ? `${item.utr ?? "—"} · ${formatDateIN(item.paidAt)}`
                      : item.transferStatus === "FAILED"
                        ? item.failureReason ?? "Failed"
                        : "Awaiting transfer"}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      <MemberDepositPanel
        shgName={member.shg.name}
        bankName={member.shg.bankName}
        bankAccountHolder={member.shg.bankAccountHolder}
        bankAccount={maskBankAccount(member.shg.bankAccount)}
        bankIfsc={member.shg.bankIfsc}
        upiId={member.shg.upiId}
        poolTotalPaise={poolTotalPaise}
        initialQrDataUrl={initialQr}
        submitAction={recordShgDepositAction}
      />

      {myDeposits.length > 0 ? (
        <Card title="My SHG Bank Deposits" subtitle="Contributions accumulated to the group bank account">
          <Table columns={["Method", "Reference", "Amount", "Date"]}>
            {myDeposits.map((dep) => (
              <tr key={dep.id}>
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
        </Card>
      ) : null}

      {slips.length === 0 ? (
        <EmptyState title={t(locale, "member.pay.empty")} hint={t(locale, "member.update.needTask")} />
      ) : (
        <div className="space-y-3">
          {slips.map((slip) => (
            <Card key={slip.id} title={slip.order.title}>
              <p className="text-muted">
                {t(locale, "member.pay.breakdown", {
                  units: slip.units,
                  rate: formatRupees(slip.ratePaise),
                  unit: slip.order.unitLabel,
                })}
              </p>
              <p className="mt-1 text-xl">
                <Money paise={slip.amountPaise} />
              </p>
              <p className="mt-1 text-sm text-muted">
                {slip.status === "PAID" ? t(locale, "member.pay.paid") : t(locale, "common.pending")}
              </p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
