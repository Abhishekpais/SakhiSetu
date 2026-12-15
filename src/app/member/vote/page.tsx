import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { voteAction } from "@/app/actions/member";
import { castDecisionBallotAction } from "@/app/actions/order-workflow";
import { castSampleBallotAction } from "@/app/actions/samples";
import { formatDateIN } from "@/lib/date";
import { formatRupees } from "@/lib/money";

export default async function MemberVotePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  const member = await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const [vote, decisionVotes, sampleVotes] = await Promise.all([
    db.vote.findFirst({
      where: { status: "OPEN", order: { shgId: member.shgId, status: "VOTING" } },
      include: { order: true },
    }),
    db.orderDecisionVote.findMany({
      where: { status: "OPEN", order: { shgId: member.shgId } },
      include: {
        order: true,
        ballots: { where: { memberId: member.id } },
      },
      orderBy: { opensAt: "desc" },
    }),
    db.sampleVote.findMany({
      where: { status: "OPEN", proposal: { shgId: member.shgId } },
      include: {
        proposal: true,
        ballots: { where: { memberId: member.id } },
      },
      orderBy: { openedAt: "desc" },
    }),
  ]);

  const myBallot = vote
    ? await db.ballot.findUnique({ where: { voteId_memberId: { voteId: vote.id, memberId: member.id } } })
    : null;

  const question = vote
    ? t(locale, "member.vote.question", {
        units: vote.order.units,
        unit: vote.order.unitLabel,
        title: vote.order.title,
      })
    : "";

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "member.vote.title")}</h1>

      {!vote && decisionVotes.length === 0 && sampleVotes.length === 0 ? (
        <EmptyState title={t(locale, "member.vote.outside")} hint={t(locale, "member.vote.rules", { quorum: 60 })} />
      ) : null}

      {decisionVotes.map((dv) => {
        const myDecisionBallot = dv.ballots[0] ?? null;
        const isExpired = dv.closesAt.getTime() < Date.now();
        return (
          <Card
            key={dv.id}
            tone="today"
            title={`${dv.kind === "FINAL_APPROVAL" ? "Final SHG Approval" : "Sample Preparation Vote"} · ${dv.order.title}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-semibold text-ink">{dv.question}</p>
              <Badge tone={isExpired ? "danger" : "info"}>
                {isExpired ? "Expired" : dv.kind.replace("_", " ")}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-muted">
              Order {dv.order.code} · {dv.order.units} {dv.order.unitLabel} · Deadline: {formatDateIN(dv.closesAt)}
            </p>
            {myDecisionBallot ? (
              <p className="mt-4 rounded-card border-2 border-success bg-[#e7f2e8] p-3 font-bold text-ink">
                ✔ Your vote is recorded: {myDecisionBallot.choice}
              </p>
            ) : isExpired ? (
              <p className="mt-4 rounded-card border border-danger bg-[#fdf3f2] p-3 text-sm font-bold text-danger">
                Voting deadline has passed.
              </p>
            ) : (
              <form action={castDecisionBallotAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input type="hidden" name="voteId" value={dv.id} />
                <input type="hidden" name="orderId" value={dv.orderId} />
                <button type="submit" name="choice" value="YES" className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-success bg-success px-4 text-lg font-bold text-white">
                  ✔ {t(locale, "member.vote.yes")}
                </button>
                <button type="submit" name="choice" value="NO" className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-danger bg-white px-4 text-lg font-bold text-danger">
                  ✕ {t(locale, "member.vote.no")}
                </button>
                <button type="submit" name="choice" value="ABSTAIN" className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-line bg-surface-low px-4 text-base font-bold text-ink">
                  — Abstain
                </button>
              </form>
            )}
          </Card>
        );
      })}

      {sampleVotes.map((sv) => {
        const mySampleBallot = sv.ballots[0] ?? null;
        const isExpired = Boolean(sv.closesAt && sv.closesAt.getTime() < Date.now());
        const voiceText = `${sv.proposal.title}. ${sv.proposalSummary}. ${sv.proposal.quantity} ${sv.proposal.unitLabel}.`;
        return (
          <Card key={sv.id} tone="today" title={`${sv.proposal.title} (${sv.proposal.code})`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-lg font-semibold text-ink">{sv.proposalSummary}</p>
              <Badge tone={isExpired ? "danger" : "info"}>
                {isExpired ? "Deadline Passed" : sv.voteKind.replace("_", " ")}
              </Badge>
            </div>
            <div className="mt-1">
              <AudioButton text={voiceText} locale={locale} label={t(locale, "common.speak")} />
            </div>
            <p className="mt-2 text-xs text-muted">
              Qty: {sv.proposal.quantity} {sv.proposal.unitLabel} · Proposed Price:{" "}
              {formatRupees(sv.proposedPricePaise)} · Quorum: {sv.quorumPct}%
              {sv.closesAt ? ` · Deadline: ${formatDateIN(sv.closesAt)}` : ""}
            </p>
            <p className="mt-1 text-xs font-semibold text-muted">
              YES: {sv.yesCount} · NO: {sv.noCount} · ABSTAIN: {sv.abstainCount}
            </p>

            {mySampleBallot ? (
              <p className="mt-4 rounded-card border-2 border-success bg-[#e7f2e8] p-3 font-bold text-ink">
                ✔ Your vote is recorded: {mySampleBallot.choice}
              </p>
            ) : isExpired ? (
              <p className="mt-4 rounded-card border border-danger bg-[#fdf3f2] p-3 text-sm font-bold text-danger">
                Voting deadline has passed.
              </p>
            ) : (
              <form action={castSampleBallotAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input type="hidden" name="voteId" value={sv.id} />
                <input type="hidden" name="returnTo" value="/member/vote" />
                <button
                  type="submit"
                  name="choice"
                  value="YES"
                  className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-success bg-success px-4 text-lg font-bold text-white"
                >
                  <span aria-hidden="true">✔</span>
                  {t(locale, "member.vote.yes")}
                </button>
                <button
                  type="submit"
                  name="choice"
                  value="NO"
                  className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-danger bg-white px-4 text-lg font-bold text-danger"
                >
                  <span aria-hidden="true">✕</span>
                  {t(locale, "member.vote.no")}
                </button>
                <button
                  type="submit"
                  name="choice"
                  value="ABSTAIN"
                  className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-card border-2 border-line bg-surface-low px-4 text-base font-bold text-ink"
                >
                  — Abstain
                </button>
              </form>
            )}
          </Card>
        );
      })}

      {vote ? (
        <Card tone="today" title={vote.order.title}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-semibold text-ink">{question}</p>
            <Badge tone="info">{t(locale, "status.VOTING")}</Badge>
          </div>
          <div className="mt-1">
            <AudioButton text={question} locale={locale} label={t(locale, "common.speak")} />
          </div>
          <p className="mt-2 text-sm text-muted">{t(locale, "member.vote.rules", { quorum: vote.quorumPct })}</p>

          {myBallot ? (
            <p className="mt-4 rounded-card border-2 border-success bg-[#e7f2e8] p-3 font-bold text-ink">
              {t(locale, "member.vote.already")}
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <form action={voteAction}>
                <input type="hidden" name="orderId" value={vote.orderId} />
                <input type="hidden" name="choice" value="YES" />
                <button
                  type="submit"
                  data-sakhi-id="vote-yes-btn"
                  className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-card border-2 border-success bg-success px-4 text-xl font-bold text-white"
                >
                  <span aria-hidden="true">✔</span>
                  {t(locale, "member.vote.yes")}
                </button>
              </form>
              <form action={voteAction}>
                <input type="hidden" name="orderId" value={vote.orderId} />
                <input type="hidden" name="choice" value="NO" />
                <button
                  type="submit"
                  data-sakhi-id="vote-no-btn"
                  className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-card border-2 border-danger bg-white px-4 text-xl font-bold text-danger"
                >
                  <span aria-hidden="true">✕</span>
                  {t(locale, "member.vote.no")}
                </button>
              </form>
            </div>
          )}
        </Card>
      ) : null}
    </div>
  );
}
