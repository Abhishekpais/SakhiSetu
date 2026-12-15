import { randomUUID } from "node:crypto";
import { OfflineTaskForm } from "@/components/OfflineTaskForm";
import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { NextStepPanel } from "@/components/NextStepPanel";
import { RecentOrderTracker } from "@/components/RecentOrderTracker";
import { Badge, Card, Money, Stat } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees, speakAmount } from "@/lib/money";
import { requireRole } from "@/lib/auth";
import Link from "next/link";
import { submitUnitsAction, updateTrainingProgressAction } from "@/app/actions/member";
import { formatDateIN } from "@/lib/date";
import { getShgFinancialSummary } from "@/lib/services/finance";

const TRAINING_MODULES = [
  { key: "quality-control", title: "Quality Inspection & Finishing", category: "PRODUCTION" },
  { key: "digital-bookkeeping", title: "Digital Bookkeeping & Earnings", category: "FINANCE" },
  { key: "packaging-branding", title: "Packaging & Buyer Labelling", category: "MARKET" },
  { key: "collective-voting", title: "SHG Governance & Voting Rights", category: "LEADERSHIP" },
] as const;

export default async function MemberTodayPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  if (!user.memberId || !user.shgId) notFound();

  const [member, allocations, slips, latestGroupOrder, allVerifiedUpdates, savingsAgg, ballotsCount, trainings, groupMinutes] = await Promise.all([
    db.member.findUnique({ where: { id: user.memberId }, include: { shg: true } }),
    db.allocation.findMany({
      where: {
        memberId: user.memberId,
        units: { gt: 0 },
        order: { status: { in: ["IN_PRODUCTION", "DELIVERY_PENDING"] } },
      },
      include: { order: { include: { quote: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.paySlip.findMany({ where: { memberId: user.memberId } }),
    db.order.findFirst({
      where: { shgId: user.shgId, status: { not: "DRAFT" } },
      orderBy: { createdAt: "desc" },
    }),
    db.taskUpdate.aggregate({
      where: { memberId: user.memberId, status: "VERIFIED" },
      _sum: { units: true },
    }),
    db.shgDeposit.aggregate({
      where: { memberId: user.memberId },
      _sum: { amountPaise: true },
    }),
    db.ballot.count({ where: { memberId: user.memberId } }),
    db.memberTraining.findMany({ where: { memberId: user.memberId } }),
    db.minute.findMany({
      where: { shgId: user.shgId },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);
  if (!member) notFound();
  const shgFinance = await getShgFinancialSummary(user.shgId);
  const openSampleVotesCount = await db.sampleVote.count({
    where: { status: "OPEN", proposal: { shgId: user.shgId } },
  });

  const totalCompletedUnits = allVerifiedUpdates._sum.units ?? 0;
  const mySavingsPaise = savingsAgg._sum.amountPaise ?? 0;
  const myContribution = shgFinance.memberContributions.find((c) => c.memberId === member.id);
  const contributionSharePct = myContribution?.sharePct ?? 0;
  const trainingMap = new Map(trainings.map((tr) => [tr.moduleKey, tr.status]));
  const completedModules = TRAINING_MODULES.filter((m) => trainingMap.get(m.key) === "COMPLETED").length;

  const updates = allocations.length
    ? await db.taskUpdate.findMany({
        where: { memberId: member.id, orderId: { in: allocations.map((row) => row.orderId) } },
      })
    : [];

  const work = allocations.map((allocation) => {
    const rows = updates.filter((row) => row.orderId === allocation.orderId);
    const confirmed = rows.reduce((sum, row) => sum + row.units, 0);
    return {
      allocation,
      confirmed,
      remaining: Math.max(0, allocation.units - confirmed),
      ratePaise: Math.floor((allocation.order.quote?.labourPaise ?? 0) / allocation.order.units),
      spentToday: rows
        .filter((row) => row.createdAt.toDateString() === new Date().toDateString())
        .reduce((sum, row) => sum + row.units, 0),
    };
  });
  const first = work[0];
  const totalRemaining = work.reduce((sum, row) => sum + row.remaining, 0);

  const trackedOrder = first?.allocation.order ?? latestGroupOrder;
  const trackedHref =
    trackedOrder?.status === "VOTING"
      ? "/member/vote"
      : first
        ? "/member/update"
        : "/member/tasks";
  const trackedSubtitle = first
    ? `Your units: ${first.confirmed}/${first.allocation.units} (${first.remaining} left)`
    : undefined;
  const paidPaise = slips.filter((slip) => slip.status === "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0);
  const pendingSlipsPaise = slips.filter((slip) => slip.status !== "PAID").reduce((sum, slip) => sum + slip.amountPaise, 0);
  const activeConfirmedPaise = work.reduce((sum, row) => sum + row.confirmed * row.ratePaise, 0);
  const duePaise = pendingSlipsPaise + activeConfirmedPaise;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "member.today.title")}</h1>
          <p className="text-sm text-muted">
            {member.name} · {member.shg.name}
          </p>
        </div>
        <Badge tone="info">{member.shg.code}</Badge>
      </div>

      <div className="overflow-hidden rounded-[12px] border border-line bg-card shadow-[0_1px_3px_rgba(27,28,25,0.04)]">
        <img
          src="/images/sample-inspection.jpg"
          alt="Handloom cotton garments crafted by the SHG"
          className="h-36 w-full object-cover sm:h-44"
        />
      </div>

      <NextStepPanel
        locale={locale}
        text={
          !first
            ? t(locale, "member.today.noTask")
            : work.length === 1
              ? first.remaining > 0
                ? t(locale, "member.today.confirm", { units: first.remaining })
                : t(locale, "member.today.noTask")
              : t(locale, "member.today.openWork", { units: totalRemaining, orders: work.length })
        }
      />

      <RecentOrderTracker
        locale={locale}
        order={trackedOrder}
        href={trackedOrder ? trackedHref : undefined}
        subtitleExtra={trackedSubtitle}
      />

      {work.length === 0 ? (
        <Card tone="today" title={t(locale, "member.today.mainTask")}>
          <p className="text-lg text-ink">{t(locale, "member.today.noTask")}</p>
        </Card>
      ) : (
        work.map(({ allocation, confirmed, remaining, ratePaise, spentToday }) => (
          <Card key={allocation.id} tone="today" title={t(locale, "member.today.mainTask")}>
            <p className="text-lg font-semibold text-ink">{allocation.order.title}</p>
            <p className="text-muted">
              {t(locale, "leader.order.units", { units: allocation.units, unit: allocation.order.unitLabel })}
            </p>
            <div className="mt-3 flex items-center gap-2 text-sm text-muted">
              <AudioButton
                text={`${allocation.order.title}. ${t(locale, "member.today.confirm", { units: remaining })}`}
                locale={locale}
                label={t(locale, "common.speak")}
              />
              <span>{t(locale, "member.today.callToConfirm")}</span>
            </div>

            <OfflineTaskForm
              submit={submitUnitsAction}
              ownerId={user.id}
              orderId={allocation.orderId}
              units={remaining}
              clientId={randomUUID()}
              queuedLabel={t(locale, "member.update.queued")}
              className="mt-4"
            >
              <button
                type="submit"
                disabled={remaining === 0}
                className="flex min-h-[72px] w-full items-center justify-center gap-3 rounded-card border-2 border-teal bg-teal px-4 text-xl font-bold text-white disabled:opacity-60"
              >
                <span aria-hidden="true">✔</span>
                {remaining > 0
                  ? t(locale, "member.today.confirm", { units: remaining })
                  : t(locale, "member.today.orderDone", { units: confirmed }                )}
              </button>
            </OfflineTaskForm>
            <p className="mt-2 text-sm text-muted">
              {t(locale, "member.today.confirmed", { units: spentToday })} · {t(locale, "common.perUnit")} {formatRupees(ratePaise)}
            </p>
          </Card>
        ))
      )}

      <div className="grid grid-cols-2 gap-3">
        <Stat label={t(locale, "member.pay.estimated")} value={<Money paise={duePaise} />} note={speakAmount(duePaise, locale)} />
        <Stat label={t(locale, "member.today.paid")} value={<Money paise={paidPaise} />} />
      </div>

      <Card
        title="Product Sample Votes &amp; Tasks"
        subtitle="Vote on new buyer requirements and track assigned sample preparation"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge tone={openSampleVotesCount > 0 ? "gold" : "neutral"}>
            {openSampleVotesCount > 0
              ? `${openSampleVotesCount} Open Sample Vote(s)`
              : "No open sample votes"}
          </Badge>
          <Link
            href="/member/samples"
            className="inline-flex min-h-[40px] items-center rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
          >
            Open Sample Votes &amp; Tasks →
          </Link>
        </div>
      </Card>

      {/* Member Empowerment Overview */}
      <Card
        title="My Empowerment &amp; Progress"
        subtitle="Your personal work, savings, group contribution, and skill training (visible only to you)"
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Completed Work" value={`${totalCompletedUnits} units`} />
          <Stat label="Group Revenue Share" value={`${contributionSharePct}%`} />
          <Stat label="My SHG Savings" value={<Money paise={mySavingsPaise} />} />
          <Stat label="Votes &amp; Participation" value={`${ballotsCount} votes`} />
        </div>

        <div className="mt-4 rounded-[10px] border border-line bg-surface-low/50 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-display text-sm font-bold text-ink">
              Skill Training Progress ({completedModules}/{TRAINING_MODULES.length} completed)
            </p>
            <AudioButton
              text={`You have completed ${totalCompletedUnits} units, contributed ${contributionSharePct} percent to group earnings, and finished ${completedModules} of ${TRAINING_MODULES.length} training modules.`}
              locale={locale}
              label={t(locale, "common.speak")}
              compact
            />
          </div>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {TRAINING_MODULES.map((mod) => {
              const status = trainingMap.get(mod.key) ?? "NOT_STARTED";
              const isDone = status === "COMPLETED";
              return (
                <form
                  key={mod.key}
                  action={updateTrainingProgressAction}
                  className="flex items-center justify-between gap-2 rounded-[8px] border border-line bg-white p-2.5"
                >
                  <input type="hidden" name="moduleKey" value={mod.key} />
                  <input type="hidden" name="title" value={mod.title} />
                  <input type="hidden" name="category" value={mod.category} />
                  <input type="hidden" name="status" value={isDone ? "IN_PROGRESS" : "COMPLETED"} />
                  <div>
                    <p className="text-xs font-bold text-ink">{mod.title}</p>
                    <p className="text-[11px] text-muted">{isDone ? "✔ Completed" : "Pending"}</p>
                  </div>
                  <button
                    type="submit"
                    className={`rounded-[8px] px-2.5 py-1 text-xs font-semibold ${
                      isDone
                        ? "border border-success bg-[#eef6f0] text-success"
                        : "border border-teal bg-teal text-white"
                    }`}
                  >
                    {isDone ? "Done" : "Mark Done"}
                  </button>
                </form>
              );
            })}
          </div>
        </div>

        {groupMinutes.length > 0 ? (
          <div className="mt-3 rounded-[10px] border border-line bg-white p-3">
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wide text-muted">
              Recent Group Meeting Decisions
            </p>
            <ul className="space-y-1.5 text-xs text-ink">
              {groupMinutes.map((m) => (
                <li key={m.id}>
                  <span className="font-semibold">{m.title ?? "Group Meeting"}</span> (
                  {formatDateIN(m.meetingDate ?? m.createdAt)}): {m.text}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
