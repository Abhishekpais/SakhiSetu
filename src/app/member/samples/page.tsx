import { castSampleBallotAction, updateSamplePrepAction } from "@/app/actions/samples";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { SamplePhotoUploader } from "@/components/SamplePhotoUploader";
import { SampleWorkflowProgress } from "@/components/SampleWorkflowProgress";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

export default async function MemberSamplesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [user, locale, sp] = await Promise.all([
    requireRole("MEMBER"),
    getLocale(),
    searchParams,
  ]);
  if (!user.memberId || !user.shgId) {
    return <EmptyState title="Member profile not found" />;
  }

  const proposals = await db.sampleProposal.findMany({
    where: { shgId: user.shgId },
    include: {
      votes: {
        include: { ballots: { where: { memberId: user.memberId } } },
        orderBy: { openedAt: "desc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  const openVotes = proposals.flatMap((p) =>
    p.votes
      .filter((v) => v.status === "OPEN")
      .map((v) => ({ proposal: p, vote: v, myBallot: v.ballots[0] ?? null })),
  );

  const mySampleTasks = proposals.filter((p) => {
    const ids = p.assignedMemberIds.split(",").map((s) => s.trim()).filter(Boolean);
    return (
      ids.includes(user.memberId!) &&
      ["SAMPLE_PREPARATION_IN_PROGRESS", "SAMPLE_READY"].includes(p.workflowStatus)
    );
  });

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">
          Product Votes &amp; Sample Preparation
        </h1>
        <p className="text-sm text-muted">
          Vote before sample preparation and before final bulk orders. Track your assigned sample tasks.
        </p>
      </div>

      {/* Active Votes */}
      <Card
        tone="today"
        title={`Open Group Votes (${openVotes.length})`}
        subtitle="Every SHG member gets one vote per decision"
      >
        {openVotes.length === 0 ? (
          <EmptyState title="No product or sample votes open right now" />
        ) : (
          <div className="space-y-4">
            {openVotes.map(({ proposal, vote, myBallot }) => {
              const voiceText = `${proposal.title}. Quantity ${proposal.quantity} ${proposal.unitLabel}. Proposed price ${formatRupees(proposal.proposedPricePaise)}. ${vote.proposalSummary}`;
              return (
                <div key={vote.id} className="space-y-3 rounded-[12px] border border-line bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <Badge tone="gold">
                        {vote.voteKind === "FINAL_BULK"
                          ? "Final Bulk Order Approval"
                          : vote.voteKind === "REVISION"
                            ? "Revised Sample Vote"
                            : "Pre-Sample SHG Vote"}
                      </Badge>
                      <h2 className="mt-1 font-display text-lg font-bold text-ink">
                        {proposal.title} ({proposal.code})
                      </h2>
                      <p className="text-xs text-muted">
                        Qty: {proposal.quantity} {proposal.unitLabel} · Proposed Price:{" "}
                        {formatRupees(proposal.proposedPricePaise)}/{proposal.unitLabel} · Est. Cost:{" "}
                        {formatRupees(proposal.estimatedUnitCostPaise)}/{proposal.unitLabel}
                        {vote.closesAt ? ` · Deadline: ${formatDateIN(vote.closesAt)}` : ""}
                      </p>
                    </div>
                    <AudioButton text={voiceText} locale={locale} label={t(locale, "common.speak")} />
                  </div>

                  <p className="text-sm text-ink">{vote.proposalSummary}</p>

                  <div className="flex flex-wrap gap-3 text-xs font-semibold text-muted">
                    <span className="text-success">YES: {vote.yesCount}</span>
                    <span className="text-danger">NO: {vote.noCount}</span>
                    <span>ABSTAIN: {vote.abstainCount}</span>
                    <span>Quorum: {vote.quorumPct}%</span>
                  </div>

                  {myBallot ? (
                    <div className="rounded-[10px] border-2 border-success bg-[#e7f2e8] p-3 font-bold text-ink">
                      ✔ Your vote is recorded: {myBallot.choice}
                    </div>
                  ) : (
                    <form action={castSampleBallotAction} className="space-y-2.5">
                      <input type="hidden" name="voteId" value={vote.id} />
                      <input
                        name="comment"
                        placeholder="Optional comment or suggestion for the group..."
                        className={inputClass}
                      />
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <button
                          type="submit"
                          name="choice"
                          value="YES"
                          className="flex min-h-[64px] items-center justify-center gap-2 rounded-card border-2 border-success bg-success px-4 text-lg font-bold text-white"
                        >
                          ✔ YES, Agree
                        </button>
                        <button
                          type="submit"
                          name="choice"
                          value="NO"
                          className="flex min-h-[64px] items-center justify-center gap-2 rounded-card border-2 border-danger bg-white px-4 text-lg font-bold text-danger"
                        >
                          ✕ NO, Reject
                        </button>
                        <button
                          type="submit"
                          name="choice"
                          value="ABSTAIN"
                          className="flex min-h-[64px] items-center justify-center gap-2 rounded-card border-2 border-line bg-surface-low px-4 text-base font-bold text-ink"
                        >
                          — Abstain
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Assigned Sample Preparation Tasks */}
      <Card
        title={`My Assigned Sample Preparation (${mySampleTasks.length})`}
        subtitle="Upload sample photos, specifications, and sample preparation cost"
      >
        {mySampleTasks.length === 0 ? (
          <EmptyState title="No sample preparation tasks assigned to you right now" />
        ) : (
          <div className="space-y-4">
            {mySampleTasks.map((p) => (
              <div key={p.id} className="space-y-3 rounded-[12px] border border-line bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-display font-bold text-ink">
                      {p.title} ({p.code})
                    </p>
                    <p className="text-xs text-muted">
                      Design: {p.proposedDesign || "—"} · Materials: {p.materialDetails || "—"}
                    </p>
                  </div>
                  <Badge tone={p.workflowStatus === "SAMPLE_READY" ? "success" : "info"}>
                    {p.workflowStatus === "SAMPLE_READY" ? "Sample Ready" : "In Progress"}
                  </Badge>
                </div>

                <form action={updateSamplePrepAction} className="space-y-3">
                  <input type="hidden" name="proposalId" value={p.id} />
                  <SamplePhotoUploader label="Upload Sample Photograph" />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted">
                        Sample Specifications
                      </label>
                      <input
                        name="sampleSpecs"
                        defaultValue={p.sampleSpecs}
                        placeholder="Dimensions, weight, fabric count..."
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted">
                        Sample Prep Cost (₹)
                      </label>
                      <input
                        name="sampleCost"
                        type="number"
                        min="0"
                        step="0.01"
                        defaultValue={(p.sampleCostPaise / 100).toFixed(2)}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <input
                    name="samplePrepNotes"
                    defaultValue={p.samplePrepNotes}
                    placeholder="Notes for team leader..."
                    className={inputClass}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      name="markReady"
                      value="0"
                      className="min-h-[44px] rounded-[8px] border border-teal bg-white px-4 text-sm font-bold text-teal"
                    >
                      Save Progress
                    </button>
                    <button
                      type="submit"
                      name="markReady"
                      value="1"
                      className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white"
                    >
                      ✔ Mark Sample Ready for Leader Review
                    </button>
                  </div>
                </form>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Transparent Voting Results & Workflow History */}
      <Card title="All SHG Sample Proposals &amp; Voting Results">
        {proposals.length === 0 ? (
          <EmptyState title="No sample proposals yet" />
        ) : (
          <div className="space-y-3">
            {proposals.map((p) => (
              <div key={p.id} className="space-y-2 rounded-[10px] border border-line bg-white p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">
                    {p.title} ({p.code})
                  </p>
                  <span className="text-xs text-muted">Round {p.roundNumber}</span>
                </div>
                <SampleWorkflowProgress status={p.workflowStatus} />
                {p.votes.length > 0 ? (
                  <ul className="space-y-1 text-xs text-muted">
                    {p.votes.map((v) => (
                      <li key={v.id}>
                        <span className="font-semibold text-ink">{v.voteKind} Vote:</span> {v.status} (YES{" "}
                        {v.yesCount} · NO {v.noCount} · ABSTAIN {v.abstainCount})
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
