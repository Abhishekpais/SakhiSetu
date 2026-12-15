import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { Bill } from "@/components/Bill";
import { FlashNote } from "@/components/FlashNote";
import { MinutesVoiceForm } from "@/components/MinutesVoiceForm";
import { SendIvrVoteCalls } from "@/components/SendIvrVoteCalls";
import { NextStepPanel } from "@/components/NextStepPanel";
import { OrderMessagesCard } from "@/components/OrderMessagesCard";
import { PinConfirm } from "@/components/PinConfirm";
import { Badge, Card, EmptyState, Money, Stat, Table, Why, inputClass } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees, formatRupeesShort } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import { evaluatePayoutGate } from "@/lib/services/money";
import { tallyVote } from "@/lib/vote";
import { NEXT_STEP, type BallotChoice } from "@/lib/types";
import {
  allocateAction,
  closeVoteAction,
  openVoteAction,
  markReadyAction,
  recordLeaderUnitsAction,
  runPayoutAction,
  saveMinutesAction,
  sendSampleAction,
  verifyHandoffAction,
} from "@/app/actions/leader";

export default async function LeaderOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [user, locale, { id }, sp] = await Promise.all([
    requireRole("LEADER"),
    getLocale(),
    params,
    searchParams,
  ]);

  const order = await db.order.findUnique({
    where: { id },
    include: {
      buyer: true,
      shg: { include: { members: { where: { active: true }, orderBy: { memberNo: "asc" } } } },
      quote: true,
      vote: { include: { ballots: true } },
      allocations: { include: { member: true } },
      handoffs: { include: { fromMember: true, toMember: true } },
      invoice: true,
      paySlips: { include: { member: true } },
      minutes: { orderBy: { createdAt: "desc" } },
      messages: { orderBy: { createdAt: "asc" } },
      payouts: { orderBy: { createdAt: "desc" } },
      taskUpdates: true,
    },
  });
  if (!order || order.shgId !== user.shgId) notFound();

  const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
  for (const ballot of order.vote?.ballots ?? []) {
    const choice = ballot.choice as BallotChoice;
    if (choice in counts) counts[choice] += 1;
  }
  const tally = order.vote
    ? tallyVote({
        activeMembers: order.shg.activeMembers || order.shg.members.length,
        quorumPct: order.vote.quorumPct,
        requiresTwoThirds: order.vote.requiresTwoThirds,
        counts,
      })
    : null;

  // PIN is entered in the payout form itself, so only vote + delivery gate here.
  const gate = evaluatePayoutGate({
    voteStatus: order.vote?.status ?? null,
    buyerApprovedDeliveryAt: order.buyerApprovedDeliveryAt,
    pinVerified: true,
  });
  const payout = order.payouts[0] ?? null;

  const verifiedUnits = order.taskUpdates
    .filter((row) => row.status === "VERIFIED")
    .reduce((sum, row) => sum + row.units, 0);
  const pendingUnits = Math.max(0, order.units - verifiedUnits);
  const progressPct = Math.min(100, Math.round((verifiedUnits / Math.max(1, order.units)) * 100));
  const isOverdue =
    !["DELIVERED", "PAYOUT_READY", "CLOSED", "VOTE_REJECTED"].includes(order.status) &&
    order.dueAt < new Date();
  const confirmedByMember = new Map<string, number>();
  for (const row of order.taskUpdates) {
    confirmedByMember.set(row.memberId, (confirmedByMember.get(row.memberId) ?? 0) + row.units);
  }
  const nextStep = t(locale, NEXT_STEP[order.status as keyof typeof NEXT_STEP]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-ink">{order.title}</h1>
          <p className="text-sm text-muted">
            {order.code} · {order.buyer.org} · {order.units} {order.unitLabel}
          </p>
        </div>
        <Badge tone={order.status === "CLOSED" ? "success" : order.status === "VOTE_REJECTED" ? "danger" : "info"}>
          {t(locale, `status.${order.status}`)}
        </Badge>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <NextStepPanel locale={locale} text={nextStep} title={t(locale, "leader.order.nextStep")} />
        </div>
        <Stat label={t(locale, "common.total")} value={<Money paise={order.totalPaise} />} note={`${t(locale, "buyer.quote.price")} ${formatRupees(order.pricePaise)}`} />
      </div>

      <Card title="Production Progress &amp; Delivery Schedule">
        <div className="grid gap-3 sm:grid-cols-4">
          <Stat label="Completed" value={`${verifiedUnits} ${order.unitLabel}`} note={`${progressPct}% done`} />
          <Stat label="Pending" value={`${pendingUnits} ${order.unitLabel}`} />
          <Stat
            label="Expected Delivery"
            value={formatDateIN(order.dueAt)}
            note={isOverdue ? "⚠ Overdue" : "On schedule"}
          />
          <Stat
            label="Buyer Rating"
            value={order.buyerRating ? `★ ${order.buyerRating}/5` : "Pending"}
          />
        </div>
        <div className="mt-3 h-3 w-full overflow-hidden rounded-full border border-line bg-surface-low">
          <div className="h-full rounded-full bg-teal" style={{ width: `${progressPct}%` }} />
        </div>
      </Card>

      {order.status === "SAMPLE_PENDING" ? (
        <Card title={t(locale, "leader.sample.title")} subtitle={t(locale, "leader.sample.body")}>
          <div className="space-y-2">
            <p className="text-sm text-ink">
              <Badge tone={order.sampleStatus === "SENT" ? "gold" : order.sampleStatus === "REJECTED" ? "danger" : "neutral"}>
                {order.sampleStatus === "SENT"
                  ? t(locale, "leader.sample.waiting")
                  : order.sampleStatus === "REJECTED"
                    ? t(locale, "leader.sample.rejected")
                    : t(locale, "leader.sample.notSent")}
              </Badge>
            </p>
            {order.sampleSentAt ? (
              <p className="text-sm text-muted">
                {t(locale, "leader.sample.sentAt", { date: order.sampleSentAt.toLocaleDateString("en-IN") })}
              </p>
            ) : null}
            {order.sampleRejectReason ? (
              <p className="text-sm text-danger">{order.sampleRejectReason}</p>
            ) : null}
            {order.sampleFeedback ? <p className="text-sm text-muted">{order.sampleFeedback}</p> : null}
            <form action={sendSampleAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button
                type="submit"
                className={
                  order.sampleStatus === "SENT"
                    ? "min-h-[44px] rounded-card border-2 border-teal bg-white px-4 font-bold text-teal hover:bg-[#eef5f3]"
                    : "min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white"
                }
              >
                {order.sampleStatus === "SENT" ? `↻ ${t(locale, "leader.sample.send")}` : t(locale, "leader.sample.send")}
              </button>
            </form>
          </div>
        </Card>
      ) : null}

      {order.quote ? (
        <Card title={t(locale, "leader.order.quote")} subtitle={t(locale, "buyer.quote.noFee")}>
          <Bill locale={locale} quote={order.quote} />
          <Why>{order.quote.formula}</Why>
        </Card>
      ) : null}

      <Card title={t(locale, "leader.order.vote")}>
        {!order.vote ? (
          order.status === "SAMPLE_APPROVED" ? (
            <form action={openVoteAction}>
              <input type="hidden" name="orderId" value={order.id} />
              <button type="submit" className="min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white">
                ✓ {t(locale, "leader.order.openVote")}
              </button>
            </form>
          ) : (
            <p className="text-muted">{t(locale, "nextStep.openVote")}</p>
          )
        ) : (
          <div>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge tone={order.vote.status === "PASSED" ? "success" : order.vote.status === "REJECTED" ? "danger" : "gold"}>
                {order.vote.status === "PASSED"
                  ? t(locale, "vote.reason.PASSED")
                  : order.vote.status === "REJECTED"
                    ? t(locale, "vote.reason.REJECTED_MAJORITY")
                    : t(locale, "status.VOTING")}
              </Badge>
              {tally ? (
                <span className="text-ink">
                  {tally.yes} / {tally.no} / {tally.abstain} · quorum {tally.quorumRequired}
                  {tally.quorumMet ? " ✓" : ""} ·{" "}
                  {tally.thresholdDescription === "TWO_THIRDS" ? "2/3" : "50%+"}
                </span>
              ) : null}
            </div>
            {tally ? (
              <Why>{`${t(locale, "common.why")}: ${tally.votesCast} of ${order.shg.activeMembers} voted, ${tally.quorumMet ? "quorum met" : "quorum not met"}`}</Why>
            ) : null}
            <p className="mt-2 text-xs font-semibold text-teal">
              IVR Phone Votes: {order.ivrYesVotes} YES · {order.ivrNoVotes} NO
            </p>
            {order.vote.status === "OPEN" ? (
              <>
                <div data-sakhi-id="leader-non-voters">
                  <SendIvrVoteCalls
                    orderId={order.id}
                    orderCode={order.code}
                    orderTitle={order.title}
                    locale={locale}
                    nonVoters={order.shg.members
                      .filter((m) => !order.vote!.ballots.some((b) => b.memberId === m.id))
                      .map((m) => ({ id: m.id, name: m.name, phone: m.phone }))}
                  />
                </div>
                <form action={closeVoteAction} className="mt-3">
                  <input type="hidden" name="orderId" value={order.id} />
                  <button type="submit" className="min-h-[48px] rounded-card border-2 border-teal bg-white px-4 font-bold text-teal">
                    {t(locale, "leader.order.closeVote")}
                  </button>
                </form>
              </>
            ) : null}
          </div>
        )}
      </Card>

      <Card title={t(locale, "leader.order.allocation")} subtitle={t(locale, "leader.order.whyAllocation")}>
        {order.allocations.length > 0 ? (
          <Table columns={[t(locale, "common.member"), t(locale, "common.units"), "Done", t(locale, "common.why")]}>
            {order.allocations.map((allocation) => {
              const done = confirmedByMember.get(allocation.memberId) ?? 0;
              return (
                <tr key={allocation.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-2 font-semibold text-ink">{allocation.member.name}</td>
                  <td className="px-3 py-2 tabular-nums">{allocation.units}</td>
                  <td className="px-3 py-2 font-semibold text-teal tabular-nums">
                    {done} / {allocation.units}
                  </td>
                  <td className="px-3 py-2 text-sm text-muted">{allocation.why}</td>
                </tr>
              );
            })}
          </Table>
        ) : null}

        {order.status === "VOTE_PASSED" || order.status === "IN_PRODUCTION" ? (
          <form action={allocateAction} className="mt-3 space-y-2">
            <input type="hidden" name="orderId" value={order.id} />
            <div className="grid gap-2 sm:grid-cols-2">
              {order.shg.members.map((member, index) => {
                const allocated = order.allocations.find((row) => row.memberId === member.id);
                const done = confirmedByMember.get(member.id) ?? 0;
                const memberCount = order.shg.members.length || 1;
                const autoUnits =
                  Math.floor(order.units / memberCount) +
                  (index < order.units % memberCount ? 1 : 0);
                const defaultUnits =
                  order.allocations.length > 0 ? (allocated?.units ?? 0) : autoUnits;
                const defaultWhy =
                  order.allocations.length > 0
                    ? (allocated?.why ?? "Available this week")
                    : "Auto-allocated evenly by capacity";
                return (
                  <div key={member.id} className="rounded-card border-2 border-line bg-white p-2">
                    <p className="text-sm font-semibold text-ink">{member.name}</p>
                    {done > 0 ? (
                      <p className="text-xs text-muted">{t(locale, "leader.order.confirmedUnits", { units: done })}</p>
                    ) : null}
                    <div className="mt-1 flex gap-2">
                      <input
                        name={`units_${member.id}`}
                        type="number"
                        min={done}
                        max={order.units}
                        defaultValue={defaultUnits}
                        aria-label={`${member.name} ${t(locale, "common.units")}`}
                        className={`${inputClass} w-24`}
                      />
                      <input
                        name={`why_${member.id}`}
                        defaultValue={defaultWhy}
                        aria-label={`${member.name} ${t(locale, "common.why")}`}
                        className={inputClass}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-sm text-muted">{t(locale, "leader.order.allocateHint")}</p>
            <button type="submit" className="min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white">
              {t(locale, "leader.order.allocateWork")}
            </button>
          </form>
        ) : null}

        {order.status === "IN_PRODUCTION" && order.allocations.length > 0 ? (
          <form
            action={recordLeaderUnitsAction}
            data-sakhi-id="leader-update-units-form"
            className="mt-4 space-y-2 rounded-card border-2 border-teal/40 bg-[#eef5f3] p-3"
          >
            <input type="hidden" name="orderId" value={order.id} />
            <p className="text-sm font-bold text-ink">Update Units Produced (Leader / Member)</p>
            <div className="grid gap-2 sm:grid-cols-3">
              <select name="memberId" required className={inputClass} defaultValue={order.allocations[0]?.memberId}>
                {order.allocations.map((a) => {
                  const done = confirmedByMember.get(a.memberId) ?? 0;
                  const left = Math.max(0, a.units - done);
                  return (
                    <option key={a.memberId} value={a.memberId}>
                      {a.member.name} ({done}/{a.units} done, {left} left)
                    </option>
                  );
                })}
              </select>
              <input
                name="units"
                type="number"
                min={1}
                max={order.units}
                defaultValue={1}
                required
                aria-label="Units produced"
                placeholder="Units produced"
                className={inputClass}
              />
              <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 text-sm font-bold text-white">
                ✓ Save Units Produced
              </button>
            </div>
          </form>
        ) : null}
      </Card>

      <Card title={t(locale, "leader.order.handoffs")}>
        {order.handoffs.length === 0 ? (
          <EmptyState title={t(locale, "common.empty")} />
        ) : (
          <div className="space-y-2">
            {order.handoffs.map((handoff) => (
              <div key={handoff.id} className="rounded-card border-2 border-line bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-ink">
                    {handoff.fromMember.name} → {handoff.toMember.name} · {handoff.units} {order.unitLabel}
                  </p>
                  <Badge tone={handoff.status === "VERIFIED" ? "success" : "warning"}>{t(locale, `status.${handoff.status}`)}</Badge>
                </div>
                {handoff.status === "ACCEPTED" ? (
                  <form action={verifyHandoffAction} className="mt-2 flex flex-wrap items-end gap-2">
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="handoffId" value={handoff.id} />
                    <input
                      name="units"
                      type="number"
                      min={1}
                      max={handoff.units}
                      defaultValue={handoff.units}
                      aria-label={t(locale, "leader.order.verifiedUnits")}
                      className={`${inputClass} w-28`}
                    />
                    <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white">
                      {t(locale, "leader.handoffs.verify")}
                    </button>
                  </form>
                ) : null}
                {handoff.status === "REQUESTED" ? <Why>{t(locale, "leader.handoffs.waitingAccept")}</Why> : null}
                {handoff.status === "VERIFIED" ? <Why>{t(locale, "leader.handoffs.verified")}</Why> : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      {order.status === "IN_PRODUCTION" ? (
        <Card title={t(locale, "leader.order.ready")} subtitle={t(locale, "leader.order.readyTitle")}>
          <p className="text-sm text-muted">
            {t(locale, "leader.order.readyBody", {
              verified: verifiedUnits,
              units: order.units,
              unitLabel: order.unitLabel,
            })}
          </p>
          <form action={markReadyAction} className="mt-3">
            <input type="hidden" name="orderId" value={order.id} />
            <button type="submit" className="min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white">
              {t(locale, "leader.order.markReady")}
            </button>
          </form>
        </Card>
      ) : null}

      <Card title={t(locale, "leader.order.minutesTitle")} subtitle={t(locale, "leader.order.minutesBody")}>
        <MinutesVoiceForm
          orderId={order.id}
          locale={locale}
          action={saveMinutesAction}
          inputClass={inputClass}
          labels={{
            title: t(locale, "leader.order.minutesTitle"),
            body: t(locale, "leader.order.minutesBody"),
            consent: t(locale, "leader.order.consent"),
            save: t(locale, "leader.order.saveMinutes"),
            listen: t(locale, "common.speak"),
          }}
        />
        {order.minutes.length > 0 ? (
          <div className="mt-3 space-y-2">
            {order.minutes.map((minute) => (
              <div key={minute.id} className="rounded-card border-2 border-line bg-white p-2.5">
                <p className="text-sm text-ink">{minute.text}</p>
                <div className="mt-2">
                  <AudioButton text={minute.text} locale={locale} label={t(locale, "common.speak")} />
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      <Card title={t(locale, "leader.payouts.title")} subtitle={t(locale, "leader.payouts.checklist")}>
        <ul className="mb-3 space-y-1 text-sm">
          <li>
            {gate.votePassed ? "✔" : "✕"} {t(locale, "leader.payouts.vote")}
          </li>
          <li>
            {gate.deliveryApproved ? "✔" : "✕"} {t(locale, "leader.payouts.delivery")}
          </li>
          <li>⚿ {t(locale, "leader.payouts.pin")}</li>
        </ul>

        {payout ? (
          <p className="mb-3 text-sm text-muted">
            {payout.status} · {formatRupeesShort(payout.amountPaise)} · {payout.attempts}×
          </p>
        ) : null}

        {payout && payout.status !== "FAILED" ? (
          // A payout is already with the bank: never invite a second one.
          <p className="text-sm font-semibold text-teal">
            {t(locale, "leader.payouts.sent")}
          </p>
        ) : gate.blockers.length === 0 ? (
          <form action={runPayoutAction}>
            <input type="hidden" name="orderId" value={order.id} />
            {payout ? (
              <p className="mb-2 text-sm font-semibold text-warning">{t(locale, "leader.payouts.failed")}</p>
            ) : null}
            <PinConfirm
              label={payout ? t(locale, "leader.payouts.retry") : t(locale, "leader.payouts.run")}
              digits={6}
              confirmLabel={t(locale, "common.confirm")}
              note={t(locale, "common.confirmWithPin")}
            />
          </form>
        ) : (
          <p className="text-sm font-semibold text-warning">
            {t(locale, "leader.payouts.blocked", { blockers: gate.blockers.join(", ") })}
          </p>
        )}

        {order.paySlips.length > 0 ? (
          <div className="mt-3">
            <Table
              columns={[
                t(locale, "common.member"),
                t(locale, "common.units"),
                t(locale, "common.amount"),
                t(locale, "common.status"),
              ]}
            >
              {order.paySlips.map((slip) => (
                <tr key={slip.id} className="border-b border-line last:border-0">
                  <td className="px-3 py-2">{slip.member.name}</td>
                  <td className="px-3 py-2 tabular-nums">{slip.units}</td>
                  <td className="px-3 py-2 tabular-nums">{formatRupees(slip.amountPaise)}</td>
                  <td className="px-3 py-2">
                    <Badge tone={slip.status === "PAID" ? "success" : "warning"}>
                      {t(locale, `status.${slip.status}`)}
                    </Badge>
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        ) : null}
      </Card>

      <OrderMessagesCard
        orderId={order.id}
        role="LEADER"
        peerLabel={order.buyer.org}
        locale={locale}
        initialMessages={order.messages.map((m) => ({
          id: m.id,
          senderRole: m.senderRole === "BUYER" ? "BUYER" : "LEADER",
          senderName: m.senderName,
          body: m.body,
          createdAt: m.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
