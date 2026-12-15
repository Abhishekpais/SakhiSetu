import Link from "next/link";
import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { Bill } from "@/components/Bill";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { buyerReviewSampleVersionAction } from "@/app/actions/order-workflow";
import { OrderMessagesCard } from "@/components/OrderMessagesCard";
import { OrderNegotiationCard } from "@/components/OrderNegotiationCard";
import { RazorpayPayButton } from "@/components/RazorpayPayButton";
import { Badge, Card, Money, Stat, Why, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import {
  approveDeliveryAction,
  approveSampleAction,
  payAction,
  rateGroupAction,
  rejectSampleAction,
  sampleFeedbackAction,
} from "@/app/actions/buyer";
import { raiseDisputeAction } from "@/app/actions/leader";

export default async function BuyerOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("BUYER");
  const locale = await getLocale();
  const { id } = await params;
  const sp = await searchParams;

  const order = await db.order.findUnique({
    where: { id },
    include: {
      quote: true,
      invoice: { include: { payments: true } },
      vote: true,
      taskUpdates: true,
      disputes: { orderBy: { openedAt: "desc" } },
      minutes: { orderBy: { createdAt: "desc" } },
      messages: { orderBy: { createdAt: "asc" } },
      payouts: true,
      shg: true,
      negotiations: { orderBy: { roundNo: "asc" } },
      sampleVersions: { orderBy: { versionNo: "desc" } },
    },
  });
  if (!order || order.buyerId !== user.buyerId) notFound();

  const verifiedUnits = order.taskUpdates.reduce((sum, row) => sum + row.units, 0);
  const advancePaid = order.invoice?.payments.some((payment) => payment.kind === "ADVANCE" && payment.status === "PAID") ?? false;
  const balancePaid = order.invoice?.payments.some((payment) => payment.kind === "BALANCE" && payment.status === "PAID") ?? false;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-ink">{order.title}</h1>
          <p className="text-sm text-muted">
            {order.code} · {order.units} {order.unitLabel}
          </p>
          <p className="text-sm text-muted">
            <Link href={`/buyer/groups/${order.shgId}`} className="font-semibold text-teal underline">
              {order.shg.name}
            </Link>
          </p>
        </div>
        <Badge tone={order.status === "CLOSED" ? "success" : "info"}>{t(locale, `status.${order.status}`)}</Badge>
      </div>

      <NextStepPanel locale={locale} text={t(locale, `status.${order.status}`)} />

      {order.quote ? (
        <Card title={t(locale, "bill.title")} subtitle={t(locale, "buyer.quote.plain")}>
          <Bill locale={locale} quote={order.quote} />
          <Why>{order.quote.formula}</Why>
        </Card>
      ) : null}

      <OrderNegotiationCard
        orderId={order.id}
        orderStatus={order.status}
        viewerRole="BUYER"
        currentPricePaise={order.pricePaise}
        defaultMaterialPaise={order.quote?.materialPaise ?? 0}
        defaultLabourPaise={order.quote?.labourPaise ?? 0}
        defaultTransportPaise={order.quote?.transportPaise ?? order.transportPaise}
        offers={order.negotiations}
      />

      {order.sampleVersions.length > 0 ? (
        <Card title="Sample Versions &amp; Buyer Review">
          <div className="space-y-3">
            <ul className="space-y-1.5 text-xs">
              {order.sampleVersions.map((sv) => (
                <li key={sv.id} className="rounded border border-line bg-white p-2">
                  <span className="font-bold text-ink">Version {sv.versionNo}</span> ·{" "}
                  <Badge tone={sv.status === "APPROVED" ? "success" : sv.status === "REJECTED" ? "danger" : "info"}>
                    {sv.status}
                  </Badge>
                  {sv.specs ? ` · ${sv.specs}` : ""}
                  {sv.buyerFeedback ? <p className="mt-1 text-teal">Feedback: {sv.buyerFeedback}</p> : null}
                </li>
              ))}
            </ul>

            {order.sampleStatus === "SENT" && order.status !== "SAMPLE_PENDING" ? (
              <form action={buyerReviewSampleVersionAction} className="space-y-2.5 rounded-[10px] border-2 border-teal bg-[#eef5f3]/60 p-3">
                <input type="hidden" name="orderId" value={order.id} />
                <p className="text-xs font-bold text-teal">
                  Sample submitted by SHG — Approve, Request Modifications, or Reject
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select name="decision" className={inputClass}>
                    <option value="APPROVE">✔ Approve Sample (Proceed to Final SHG Approval)</option>
                    <option value="MODIFY">✎ Request Modifications</option>
                    <option value="REJECT">✕ Reject Sample</option>
                  </select>
                  <input
                    name="feedback"
                    required
                    placeholder="Feedback or modification notes..."
                    className={inputClass}
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[42px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
                >
                  Submit Sample Review
                </button>
              </form>
            ) : null}
          </div>
        </Card>
      ) : null}

      {order.status === "SAMPLE_PENDING" ? (
        <Card title={t(locale, "leader.sample.title")} subtitle={t(locale, "buyer.sample.reviewBody")}>
          <div className="mb-4 overflow-hidden rounded-[12px] border border-line">
            <img
              src="/images/sample-inspection.jpg"
              alt="Handloom cotton kurtis and scarf sample inspection"
              className="h-44 w-full object-cover"
            />
          </div>
          {order.sampleStatus === "SENT" ? (
            <div className="space-y-4">
              <p className="text-sm font-semibold text-teal">{t(locale, "buyer.sample.sent")}</p>

              <form action={approveSampleAction} className="space-y-2">
                <input type="hidden" name="orderId" value={order.id} />
                <label className="block">
                  <span className="mb-1 block text-sm font-bold text-ink">{t(locale, "buyer.sample.advance")}</span>
                  <select name="advancePct" className={inputClass} defaultValue="30">
                    <option value="30">30%</option>
                    <option value="40">40%</option>
                    <option value="50">50%</option>
                  </select>
                </label>
                <button type="submit" className="min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white">
                  ✔ {t(locale, "buyer.sample.approve")}
                </button>
              </form>

              <div className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
                <form action={rejectSampleAction} className="space-y-2">
                  <input type="hidden" name="orderId" value={order.id} />
                  <label className="block">
                    <span className="mb-1 block text-sm font-bold text-ink">{t(locale, "buyer.sample.rejectReason")}</span>
                    <textarea name="reason" rows={2} required className={inputClass} />
                  </label>
                  <button
                    type="submit"
                    className="min-h-[44px] rounded-card border-2 border-danger bg-white px-3 font-semibold text-danger"
                  >
                    {t(locale, "buyer.sample.reject")}
                  </button>
                </form>

                <form action={sampleFeedbackAction} className="space-y-2">
                  <input type="hidden" name="orderId" value={order.id} />
                  <label className="block">
                    <span className="mb-1 block text-sm font-bold text-ink">{t(locale, "buyer.sample.feedback")}</span>
                    <textarea name="feedback" rows={2} className={inputClass} />
                  </label>
                  <button type="submit" className="min-h-[44px] rounded-card border-2 border-line bg-white px-3 font-semibold text-ink">
                    {t(locale, "buyer.sample.feedbackSend")}
                  </button>
                </form>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-ink">
                {order.sampleStatus === "REJECTED" ? t(locale, "buyer.sample.rejectedNote") : t(locale, "buyer.sample.notSent")}
              </p>
              {order.sampleRejectReason ? (
                <p className="text-sm text-muted">
                  {t(locale, "buyer.sample.rejectReason")}: {order.sampleRejectReason}
                </p>
              ) : null}
            </div>
          )}

          {order.sampleFeedback ? (
            <p className="mt-3 text-sm text-muted">
              {t(locale, "buyer.sample.yourFeedback")}: {order.sampleFeedback}
            </p>
          ) : null}
        </Card>
      ) : null}

      {order.invoice ? (
        <Card title={t(locale, "buyer.payments.title")} subtitle={t(locale, "buyer.payments.mock")}>
          <div className="grid gap-3 sm:grid-cols-2">
            <Stat
              label={t(locale, "buyer.payments.advance")}
              value={<Money paise={order.invoice.advancePaise} />}
              note={advancePaid ? t(locale, "buyer.payments.paid") : t(locale, "common.pending")}
            />
            <Stat
              label={t(locale, "buyer.payments.balance")}
              value={<Money paise={order.invoice.balancePaise} />}
              note={balancePaid ? t(locale, "buyer.payments.paid") : t(locale, "common.pending")}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {!advancePaid && order.invoice.advancePaise > 0 ? (
              <div className="flex flex-wrap items-start gap-2">
                <RazorpayPayButton
                  orderId={order.id}
                  kind="ADVANCE"
                  label={t(locale, "buyer.payments.pay", { amount: formatRupees(order.invoice.advancePaise) })}
                  primary
                />
                <form action={payAction}>
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="kind" value="ADVANCE" />
                  <button type="submit" className="min-h-[48px] rounded-card border border-line bg-white px-3 text-xs font-semibold text-muted">
                    Instant Test Pay
                  </button>
                </form>
              </div>
            ) : null}
            {!balancePaid && order.buyerApprovedDeliveryAt ? (
              <div className="flex flex-wrap items-start gap-2">
                <RazorpayPayButton
                  orderId={order.id}
                  kind="BALANCE"
                  label={t(locale, "buyer.payments.pay", { amount: formatRupees(order.invoice.balancePaise) })}
                  primary={false}
                />
                <form action={payAction}>
                  <input type="hidden" name="orderId" value={order.id} />
                  <input type="hidden" name="kind" value="BALANCE" />
                  <button type="submit" className="min-h-[48px] rounded-card border border-line bg-white px-3 text-xs font-semibold text-muted">
                    Instant Test Pay
                  </button>
                </form>
              </div>
            ) : null}
          </div>
          {order.invoice.payments.length > 0 ? (
            <ul className="mt-3 divide-y divide-line rounded-[10px] border border-line bg-surface-low text-xs">
              {order.invoice.payments.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span className="font-semibold text-ink">
                    {p.kind} · {formatRupees(p.amountPaise)}
                  </span>
                  <span className="font-mono text-muted">
                    {p.provider} · {p.providerRef ?? "—"}
                  </span>
                  <Badge tone={p.status === "PAID" ? "success" : p.status === "FAILED" || p.status === "CANCELLED" ? "danger" : "gold"}>
                    {p.status}
                  </Badge>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      <Card title={t(locale, "buyer.tracking.title")} subtitle={t(locale, "buyer.tracking.groupOnly")}>
        <p className="text-ink">
          {t(locale, "buyer.tracking.progress", { done: verifiedUnits, total: order.units, unit: order.unitLabel })}
        </p>
        <div
          className="mt-2 h-5 w-full overflow-hidden rounded-pill border-2 border-line bg-[#f1ebdf]"
          role="img"
          aria-label={`${verifiedUnits} / ${order.units}`}
        >
          <div
            className="h-full bg-teal"
            style={{ width: `${Math.min(100, Math.round((verifiedUnits / order.units) * 100))}%` }}
          />
        </div>
        {order.status === "DELIVERY_PENDING" ? (
          <form action={approveDeliveryAction} className="mt-3">
            <input type="hidden" name="orderId" value={order.id} />
            <button type="submit" className="min-h-[48px] rounded-card border-2 border-success bg-success px-4 font-bold text-white">
              ✔ {t(locale, "buyer.sample.delivery")}
            </button>
          </form>
        ) : null}
        {order.buyerApprovedDeliveryAt ? <p className="mt-2 text-success">{t(locale, "buyer.sample.deliveryDone")}</p> : null}
      </Card>

      {order.buyerApprovedDeliveryAt ? (
        <Card title={t(locale, "buyer.groups.ratingNow")}>
          {order.buyerRating ? (
            <p className="text-ink">
              {t(locale, "buyer.groups.rated")}: {"★".repeat(order.buyerRating)}
              {"☆".repeat(5 - order.buyerRating)}
            </p>
          ) : (
            <form action={rateGroupAction} className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="orderId" value={order.id} />
              <label className="block">
                <span className="mb-1 block text-sm font-bold text-ink">{t(locale, "buyer.groups.rating")}</span>
                <select name="rating" className={`${inputClass} w-32`} defaultValue="5">
                  {[5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      {"★".repeat(value)}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white">
                {t(locale, "buyer.groups.ratingNow")}
              </button>
            </form>
          )}
        </Card>
      ) : null}

      <Card title={t(locale, "buyer.documents.title")}>
        <ul className="space-y-2">
          <li>
            <Link href="/buyer/documents" className="font-semibold text-teal underline">
              {t(locale, "buyer.documents.invoice")} · {order.code}
            </Link>
          </li>
          {order.minutes[0] ? (
            <li className="flex flex-wrap items-center justify-between gap-2 text-sm text-ink">
              <span>
                {t(locale, "buyer.documents.minutes")}: {order.minutes[0].text}
              </span>
              <AudioButton text={order.minutes[0].text} locale={locale} label={t(locale, "common.speak")} compact />
            </li>
          ) : null}
        </ul>
      </Card>

      <OrderMessagesCard
        orderId={order.id}
        role="BUYER"
        peerLabel={order.shg.name}
        locale={locale}
        initialMessages={order.messages.map((m) => ({
          id: m.id,
          senderRole: m.senderRole === "BUYER" ? "BUYER" : "LEADER",
          senderName: m.senderName,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        }))}
      />

      <Card title={t(locale, "buyer.disputes.title")}>
        {order.disputes.length > 0 ? (
          <ul className="mb-3 space-y-1 text-sm">
            {order.disputes.map((dispute) => (
              <li key={dispute.id} className="text-ink">
                {dispute.reason} · {t(locale, `status.${dispute.status === "OPS_RULING" ? "OPEN" : dispute.status}`)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-3 text-sm text-muted">{t(locale, "buyer.disputes.none")}</p>
        )}
        <form action={raiseDisputeAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="orderId" value={order.id} />
          <input name="reason" required aria-label={t(locale, "buyer.disputes.raise")} className={`${inputClass} max-w-sm`} />
          <button type="submit" className="min-h-[44px] rounded-card border-2 border-line bg-white px-3 font-semibold text-ink">
            {t(locale, "buyer.disputes.raise")}
          </button>
        </form>
      </Card>
    </div>
  );
}
