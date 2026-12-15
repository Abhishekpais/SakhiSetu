import Link from "next/link";
import {
  assignSamplePrepAction,
  closeSampleVoteAction,
  confirmBulkOrderFromProposalAction,
  createLeaderProposalAction,
  initiateShgDiscussionAction,
  openSampleVoteAction,
  submitSampleToBuyerAction,
  updateSamplePrepAction,
} from "@/app/actions/samples";
import { FlashNote } from "@/components/FlashNote";
import { SamplePhotoUploader } from "@/components/SamplePhotoUploader";
import { SampleWorkflowProgress } from "@/components/SampleWorkflowProgress";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

export default async function LeaderSamplesPage({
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

  const [proposals, members, orders] = await Promise.all([
    db.sampleProposal.findMany({
      where: { shgId: user.shgId },
      include: {
        buyer: { select: { org: true, contact: true } },
        votes: {
          include: {
            ballots: {
              include: { member: { select: { id: true, name: true, memberNo: true } } },
            },
          },
          orderBy: { openedAt: "desc" },
        },
        logs: { orderBy: { createdAt: "desc" }, take: 6 },
      },
      orderBy: { updatedAt: "desc" },
    }),
    db.member.findMany({
      where: { shgId: user.shgId, active: true },
      orderBy: { memberNo: "asc" },
    }),
    db.order.findMany({
      where: { shgId: user.shgId, status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      select: { id: true, code: true, title: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const defaultDeadline = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">
          Sample Approval &amp; Democratic Voting Workflow
        </h1>
        <p className="text-sm text-muted">
          Enforced sequence: SHG Vote → Sample Preparation → Buyer Review → Final SHG Approval → Bulk Production.
        </p>
      </div>

      <Card
        title="Create New Sample Voting Proposal"
        subtitle={`Eligible SHG members (${members.length} active) will vote before sample preparation`}
      >
        <form action={createLeaderProposalAction} className="grid gap-2.5 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Link to Order (Optional)</label>
            <select name="orderId" className={inputClass}>
              <option value="">Standalone / New Requirement</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} — {o.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Product Title *</label>
            <input name="title" required placeholder="e.g. Handcrafted Jute Tote" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Category</label>
            <select name="category" className={inputClass}>
              <option value="HANDICRAFTS">Handicrafts</option>
              <option value="GARMENTS">Garments &amp; Handloom</option>
              <option value="FOOD">Food &amp; Spices</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Quantity *</label>
            <input name="quantity" type="number" min="1" defaultValue="100" required className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Unit Label</label>
            <input name="unitLabel" defaultValue="pieces" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Voting Deadline *</label>
            <input name="closesAt" type="date" defaultValue={defaultDeadline} required className={inputClass} />
          </div>
          <input name="proposedDesign" placeholder="Proposed design & specs" className={inputClass} />
          <input name="materialDetails" placeholder="Material details (e.g. 300 GSM Jute)" className={inputClass} />
          <input name="dimensions" placeholder="Dimensions (e.g. 38x32 cm)" className={inputClass} />
          <input name="estimatedUnitCost" type="number" min="0" step="0.01" defaultValue="120" placeholder="Est. Unit Cost (₹)" className={inputClass} />
          <input name="proposedPrice" type="number" min="1" step="0.01" defaultValue="180" placeholder="Proposed Selling Price (₹)" className={inputClass} />
          <input name="sampleCost" type="number" min="0" step="0.01" defaultValue="350" placeholder="Sample Prep Cost (₹)" className={inputClass} />
          <input
            name="votingQuestion"
            placeholder="Voting question (e.g. Approve making sample & selling at ₹180/pc?)"
            className={`${inputClass} sm:col-span-2`}
          />
          <input type="hidden" name="openVoteNow" value="1" />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white hover:bg-teal-dark"
          >
            + Create &amp; Open Member Vote
          </button>
        </form>
      </Card>

      {proposals.length === 0 ? (
        <EmptyState
          title="No buyer sample requirements yet"
          hint="When a buyer submits a product requirement, it will appear here for SHG discussion and voting."
        />
      ) : (
        <div className="space-y-5">
          {proposals.map((p) => {
            const openVote = p.votes.find((v) => v.status === "OPEN");
            const hasPassedPreVote = p.votes.some(
              (v) => (v.voteKind === "PRE_SAMPLE" || v.voteKind === "REVISION") && v.status === "PASSED",
            );
            const hasPassedFinalVote = p.votes.some(
              (v) => v.voteKind === "FINAL_BULK" && v.status === "PASSED",
            );
            const canDiscuss = [
              "BUYER_REQUIREMENT_RECEIVED",
              "SHG_DISCUSSION_PENDING",
              "SHG_REJECTED",
              "MODIFICATION_REQUESTED",
            ].includes(p.workflowStatus);
            const canOpenPreVote =
              !openVote &&
              ["SHG_DISCUSSION_PENDING", "BUYER_REQUIREMENT_RECEIVED", "SHG_REJECTED"].includes(
                p.workflowStatus,
              );
            const canOpenRevisionVote =
              !openVote && p.workflowStatus === "MODIFICATION_REQUESTED" && p.needsSecondVote;
            const canAssignPrep =
              hasPassedPreVote &&
              (p.workflowStatus === "SHG_APPROVED" ||
                (p.workflowStatus === "MODIFICATION_REQUESTED" && !p.needsSecondVote));
            const isInPrep = p.workflowStatus === "SAMPLE_PREPARATION_IN_PROGRESS";
            const isSampleReady = p.workflowStatus === "SAMPLE_READY";
            const isBuyerApproved = p.workflowStatus === "BUYER_APPROVED";
            const canConfirmBulk =
              p.workflowStatus === "FINAL_SHG_APPROVAL_PENDING" && hasPassedFinalVote && !p.orderId;

            const estTotalCostPaise = p.estimatedUnitCostPaise * p.quantity;
            const estTotalRevenuePaise = p.proposedPricePaise * p.quantity;
            const estProfitPaise = Math.max(0, estTotalRevenuePaise - estTotalCostPaise);

            let photos: string[] = [];
            try {
              photos = JSON.parse(p.samplePhotos || "[]") as string[];
            } catch {
              photos = [];
            }

            return (
              <Card
                key={p.id}
                title={`${p.title} (${p.code})`}
                subtitle={`${p.buyer?.org ?? "Buyer"} · ${p.quantity} ${p.unitLabel} · Budget ${formatRupees(p.budgetPaise)}/unit · Round ${p.roundNumber}`}
              >
                <div className="space-y-4">
                  <SampleWorkflowProgress status={p.workflowStatus} />

                  <div className="grid gap-3 rounded-[10px] border border-line bg-surface-low/60 p-3 text-xs sm:grid-cols-2">
                    <div>
                      <p className="font-bold text-ink">Buyer Requirement</p>
                      <p className="mt-1 text-ink">{p.description}</p>
                      {p.qualityExpectation ? (
                        <p className="mt-1 text-muted">Quality: {p.qualityExpectation}</p>
                      ) : null}
                      {p.targetDeliveryAt ? (
                        <p className="mt-0.5 text-muted">Target Delivery: {formatDateIN(p.targetDeliveryAt)}</p>
                      ) : null}
                    </div>
                    <div>
                      <p className="font-bold text-ink">Costing &amp; Profit Estimate</p>
                      <p className="mt-1 text-ink">
                        Est. Cost: {formatRupees(p.estimatedUnitCostPaise)}/{p.unitLabel} · Proposed Price:{" "}
                        {formatRupees(p.proposedPricePaise)}/{p.unitLabel}
                      </p>
                      <p className="mt-0.5 font-semibold text-teal">
                        Est. Bulk Profit: {formatRupees(estProfitPaise)} ({p.quantity} {p.unitLabel})
                      </p>
                      {p.sampleCostPaise > 0 ? (
                        <p className="mt-0.5 text-muted">Sample Cost: {formatRupees(p.sampleCostPaise)}</p>
                      ) : null}
                    </div>
                  </div>

                  {p.buyerFeedback ? (
                    <div className="rounded-[10px] border border-gold/50 bg-gold-soft/50 p-3 text-xs text-ink">
                      <p className="font-bold">Buyer Feedback ({p.needsSecondVote ? "Requires 2nd SHG Vote" : "Minor Revision"}):</p>
                      <p className="mt-0.5">{p.buyerFeedback}</p>
                      {p.buyerSuggestedPricePaise ? (
                        <p className="mt-0.5 font-semibold text-teal">
                          Buyer Suggested Price: {formatRupees(p.buyerSuggestedPricePaise)}/{p.unitLabel}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {photos.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {photos.map((src, i) => (
                        <img
                          key={i}
                          src={src}
                          alt={`Sample ${i + 1}`}
                          className="h-20 w-20 rounded-[8px] border border-line object-cover"
                        />
                      ))}
                    </div>
                  ) : null}

                  {/* STEP 2: SHG Discussion & Costing */}
                  {canDiscuss ? (
                    <form action={initiateShgDiscussionAction} className="space-y-2.5 rounded-[10px] border border-line bg-white p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <p className="font-display text-sm font-bold text-ink">
                        Step 2: SHG Discussion &amp; Costing Proposal
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          name="proposedDesign"
                          defaultValue={p.proposedDesign}
                          placeholder="Proposed Design"
                          className={inputClass}
                        />
                        <input
                          name="materialDetails"
                          defaultValue={p.materialDetails}
                          placeholder="Material Details"
                          className={inputClass}
                        />
                        <input
                          name="dimensions"
                          defaultValue={p.dimensions}
                          placeholder="Dimensions (e.g. 40x35 cm)"
                          className={inputClass}
                        />
                        <input
                          name="estimatedUnitCost"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={p.estimatedUnitCostPaise ? (p.estimatedUnitCostPaise / 100).toFixed(2) : "180"}
                          placeholder="Est. Unit Cost (₹)"
                          className={inputClass}
                        />
                        <input
                          name="proposedPrice"
                          type="number"
                          min="1"
                          step="0.01"
                          defaultValue={p.proposedPricePaise ? (p.proposedPricePaise / 100).toFixed(2) : (p.budgetPaise / 100).toFixed(2)}
                          placeholder="Proposed Selling Price (₹)"
                          className={inputClass}
                        />
                        <input
                          name="sampleCost"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={p.sampleCostPaise ? (p.sampleCostPaise / 100).toFixed(2) : "350"}
                          placeholder="Sample Prep Cost (₹)"
                          className={inputClass}
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          name="productionTimeline"
                          defaultValue={p.productionTimeline || "14 days after buyer approval"}
                          placeholder="Expected bulk production timeline"
                          className={`${inputClass} max-w-sm`}
                        />
                        <button
                          type="submit"
                          className="min-h-[44px] rounded-[8px] border border-teal bg-white px-4 text-xs font-bold text-teal hover:bg-[#eef5f3]"
                        >
                          Save Discussion Proposal
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {/* STEP 3 & 7: Open Pre-Sample or Revision Vote */}
                  {canOpenPreVote || canOpenRevisionVote ? (
                    <form action={openSampleVoteAction} className="flex flex-wrap items-center gap-2 rounded-[10px] border border-teal/40 bg-[#eef5f3]/60 p-3">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <input
                        type="hidden"
                        name="voteKind"
                        value={canOpenRevisionVote ? "REVISION" : "PRE_SAMPLE"}
                      />
                      <input
                        name="proposalSummary"
                        defaultValue={`Approve sample preparation for ${p.title} at ${formatRupees(p.proposedPricePaise || p.budgetPaise)}/${p.unitLabel}?`}
                        className={`${inputClass} flex-1`}
                      />
                      <input
                        name="closesAt"
                        type="date"
                        defaultValue={defaultDeadline}
                        aria-label="Voting deadline"
                        className={`${inputClass} max-w-[160px]`}
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
                      >
                        {canOpenRevisionVote ? "Open 2nd SHG Revision Vote" : "Open SHG Member Vote"}
                      </button>
                    </form>
                  ) : null}

                  {/* ACTIVE VOTE TALLY & CLOSE */}
                  {openVote ? (() => {
                    const votedIds = new Set(openVote.ballots.map((b) => b.memberId));
                    const notVoted = members.filter((m) => !votedIds.has(m.id));
                    return (
                      <div className="space-y-2 rounded-[10px] border-2 border-gold bg-gold-soft/40 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-display text-sm font-bold text-ink">
                              Active Vote: {openVote.voteKind} (Round {openVote.roundNumber})
                            </p>
                            <p className="text-xs text-ink">{openVote.proposalSummary}</p>
                            <p className="mt-1 text-xs font-semibold text-muted">
                              Eligible: {members.length} · Votes Received: {openVote.ballots.length}/{members.length} ·
                              YES: {openVote.yesCount} · NO: {openVote.noCount} · ABSTAIN: {openVote.abstainCount} ·
                              Quorum {openVote.quorumPct}%
                              {openVote.closesAt ? ` · Deadline: ${formatDateIN(openVote.closesAt)}` : ""}
                            </p>
                          </div>
                          <form action={closeSampleVoteAction}>
                            <input type="hidden" name="voteId" value={openVote.id} />
                            <button
                              type="submit"
                              className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
                            >
                              Close &amp; Tally Vote
                            </button>
                          </form>
                        </div>
                        <div className="grid gap-2 border-t border-line/60 pt-2 text-[11px] sm:grid-cols-2">
                          <div>
                            <span className="font-bold text-success">Voted ({openVote.ballots.length}): </span>
                            {openVote.ballots.length === 0
                              ? "None yet"
                              : openVote.ballots.map((b) => `${b.member.name} (${b.choice})`).join(", ")}
                          </div>
                          <div>
                            <span className="font-bold text-warning">Pending ({notVoted.length}): </span>
                            {notVoted.length === 0 ? "All voted" : notVoted.map((m) => m.name).join(", ")}
                          </div>
                        </div>
                      </div>
                    );
                  })() : null}

                  {/* STEP 4: Assign Sample Preparation (Strictly gated on SHG Approval) */}
                  {canAssignPrep ? (
                    <form action={assignSamplePrepAction} className="space-y-2.5 rounded-[10px] border border-teal bg-[#eef5f3]/60 p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <p className="font-display text-sm font-bold text-teal">
                        Step 4: Assign Sample Preparation to SHG Members
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {members.map((m) => (
                          <label key={m.id} className="flex items-center gap-1.5 rounded border border-line bg-white px-2 py-1 text-xs">
                            <input type="checkbox" name="memberIds" value={m.id} />
                            <span>{m.name}</span>
                          </label>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <input
                          name="notes"
                          placeholder="Instructions for sample team..."
                          className={`${inputClass} flex-1`}
                        />
                        <button
                          type="submit"
                          className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
                        >
                          Assign Sample Prep
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {/* STEP 4B: Update Sample Prep & Mark Ready */}
                  {isInPrep ? (
                    <form action={updateSamplePrepAction} className="space-y-2.5 rounded-[10px] border border-line bg-white p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <p className="font-display text-sm font-bold text-ink">
                        Sample Preparation Progress (Leader Review / Photo Upload)
                      </p>
                      <SamplePhotoUploader label="Upload Sample Photo" />
                      <div className="grid gap-2 sm:grid-cols-2">
                        <input
                          name="sampleSpecs"
                          defaultValue={p.sampleSpecs}
                          placeholder="Final sample specs & dimensions"
                          className={inputClass}
                        />
                        <input
                          name="sampleCost"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={(p.sampleCostPaise / 100).toFixed(2)}
                          placeholder="Actual Sample Cost (₹)"
                          className={inputClass}
                        />
                      </div>
                      <input
                        name="samplePrepNotes"
                        defaultValue={p.samplePrepNotes}
                        placeholder="Sample inspection notes"
                        className={inputClass}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          name="markReady"
                          value="0"
                          className="min-h-[40px] rounded-[8px] border border-teal bg-white px-3 text-xs font-bold text-teal"
                        >
                          Save Progress
                        </button>
                        <button
                          type="submit"
                          name="markReady"
                          value="1"
                          className="min-h-[40px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white"
                        >
                          ✔ Mark Sample Ready
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {/* STEP 5: Submit Sample to Buyer */}
                  {isSampleReady ? (
                    <form action={submitSampleToBuyerAction} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border-2 border-teal bg-[#eef5f3] p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <p className="text-xs font-semibold text-ink">
                        Sample is ready and SHG-approved. Submit to {p.buyer?.org ?? "Buyer"} for review.
                      </p>
                      <button
                        type="submit"
                        className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-5 text-xs font-bold text-white"
                      >
                        Send Sample to Buyer →
                      </button>
                    </form>
                  ) : null}

                  {/* STEP 8: Final SHG Bulk Order Vote & Confirmation */}
                  {isBuyerApproved && !openVote ? (
                    <form action={openSampleVoteAction} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border-2 border-success bg-[#eef6f0] p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <input type="hidden" name="voteKind" value="FINAL_BULK" />
                      <input
                        type="hidden"
                        name="proposalSummary"
                        value={`Final SHG approval for bulk order: ${p.quantity} ${p.unitLabel} of ${p.title}. Total Est. Profit ${formatRupees(estProfitPaise)}.`}
                      />
                      <p className="text-xs font-semibold text-ink">
                        Buyer approved the sample! Conduct Final SHG Bulk Order Vote before production.
                      </p>
                      <button
                        type="submit"
                        className="min-h-[44px] rounded-[8px] border border-success bg-success px-4 text-xs font-bold text-white"
                      >
                        Open Final SHG Bulk Vote
                      </button>
                    </form>
                  ) : null}

                  {canConfirmBulk ? (
                    <form action={confirmBulkOrderFromProposalAction} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border-2 border-success bg-[#e7f2e8] p-3.5">
                      <input type="hidden" name="proposalId" value={p.id} />
                      <p className="text-xs font-bold text-success">
                        ✔ Final SHG Vote Passed! Ready to confirm bulk order and allocate work to members.
                      </p>
                      <button
                        type="submit"
                        className="min-h-[44px] rounded-[8px] border border-success bg-success px-5 text-xs font-bold text-white"
                      >
                        Confirm Bulk Order &amp; Start Production →
                      </button>
                    </form>
                  ) : null}

                  {p.orderId ? (
                    <div className="flex items-center justify-between rounded-[10px] border border-success bg-[#eef6f0] p-3">
                      <span className="text-xs font-bold text-success">
                        Converted to Confirmed Bulk Order
                      </span>
                      <Link
                        href={`/leader/orders/${p.orderId}`}
                        className="rounded-[8px] bg-teal px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Manage Order &amp; Work Allocation →
                      </Link>
                    </div>
                  ) : null}

                  {/* Auditable Decision History */}
                  {p.logs.length > 0 ? (
                    <div className="border-t border-line pt-2.5">
                      <p className="mb-1 text-[11px] font-bold uppercase tracking-wide text-muted">
                        Decision &amp; Approval History
                      </p>
                      <ul className="space-y-1 text-[11px] text-muted">
                        {p.logs.map((log) => (
                          <li key={log.id}>
                            <span className="font-semibold text-ink">{log.actorName} ({log.actorRole}):</span>{" "}
                            {log.action} {log.note ? `— ${log.note}` : ""} · {formatDateIN(log.createdAt)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
