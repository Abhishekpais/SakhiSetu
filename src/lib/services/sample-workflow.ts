import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import type { AuthUser } from "@/lib/session";
import { computeQuote } from "@/lib/quote";
import { tallyVote } from "@/lib/vote";
import type { BallotChoice, Category } from "@/lib/types";

export const SAMPLE_WORKFLOW_STATUSES = [
  "BUYER_REQUIREMENT_RECEIVED",
  "SHG_DISCUSSION_PENDING",
  "VOTING_IN_PROGRESS",
  "SHG_APPROVED",
  "SHG_REJECTED",
  "SAMPLE_PREPARATION_IN_PROGRESS",
  "SAMPLE_READY",
  "SAMPLE_SUBMITTED_TO_BUYER",
  "BUYER_REVIEW_PENDING",
  "MODIFICATION_REQUESTED",
  "BUYER_APPROVED",
  "FINAL_SHG_APPROVAL_PENDING",
  "BULK_ORDER_CONFIRMED",
  "PRODUCTION_IN_PROGRESS",
  "QUALITY_CHECK",
  "READY_FOR_DELIVERY",
  "DELIVERED",
] as const;

export type SampleWorkflowStatus = (typeof SAMPLE_WORKFLOW_STATUSES)[number];

export const SAMPLE_STATUS_LABEL: Record<SampleWorkflowStatus, string> = {
  BUYER_REQUIREMENT_RECEIVED: "Buyer Requirement Received",
  SHG_DISCUSSION_PENDING: "SHG Discussion Pending",
  VOTING_IN_PROGRESS: "Voting in Progress",
  SHG_APPROVED: "SHG Approved",
  SHG_REJECTED: "SHG Rejected",
  SAMPLE_PREPARATION_IN_PROGRESS: "Sample Preparation in Progress",
  SAMPLE_READY: "Sample Ready",
  SAMPLE_SUBMITTED_TO_BUYER: "Sample Submitted to Buyer",
  BUYER_REVIEW_PENDING: "Buyer Review Pending",
  MODIFICATION_REQUESTED: "Modification Requested",
  BUYER_APPROVED: "Buyer Approved",
  FINAL_SHG_APPROVAL_PENDING: "Final SHG Approval Pending",
  BULK_ORDER_CONFIRMED: "Bulk Order Confirmed",
  PRODUCTION_IN_PROGRESS: "Production in Progress",
  QUALITY_CHECK: "Quality Check",
  READY_FOR_DELIVERY: "Ready for Delivery",
  DELIVERED: "Delivered",
};

export const SAMPLE_STATUS_STEP: Record<SampleWorkflowStatus, number> = {
  BUYER_REQUIREMENT_RECEIVED: 1,
  SHG_DISCUSSION_PENDING: 2,
  VOTING_IN_PROGRESS: 3,
  SHG_APPROVED: 4,
  SHG_REJECTED: 5,
  SAMPLE_PREPARATION_IN_PROGRESS: 6,
  SAMPLE_READY: 7,
  SAMPLE_SUBMITTED_TO_BUYER: 8,
  BUYER_REVIEW_PENDING: 9,
  MODIFICATION_REQUESTED: 10,
  BUYER_APPROVED: 11,
  FINAL_SHG_APPROVAL_PENDING: 12,
  BULK_ORDER_CONFIRMED: 13,
  PRODUCTION_IN_PROGRESS: 14,
  QUALITY_CHECK: 15,
  READY_FOR_DELIVERY: 16,
  DELIVERED: 17,
};

/** Stage-gate guard: Sample preparation requires SHG voting approval (or minor non-voting revision). */
export function assertCanStartSamplePrep(input: {
  workflowStatus: string;
  needsSecondVote: boolean;
  hasPassedPreVote: boolean;
}) {
  if (!input.hasPassedPreVote) {
    throw new Error("SHG_VOTE_REQUIRED_BEFORE_SAMPLE");
  }
  const allowed =
    input.workflowStatus === "SHG_APPROVED" ||
    (input.workflowStatus === "MODIFICATION_REQUESTED" && !input.needsSecondVote);
  if (!allowed) {
    throw new Error("SAMPLE_PREP_NOT_APPROVED");
  }
}

/** Stage-gate guard: Sample submission to buyer requires SAMPLE_READY + passed SHG vote. */
export function assertCanSubmitSampleToBuyer(input: {
  workflowStatus: string;
  hasPassedPreVote: boolean;
}) {
  if (!input.hasPassedPreVote) {
    throw new Error("SHG_VOTE_REQUIRED_BEFORE_SUBMIT");
  }
  if (input.workflowStatus !== "SAMPLE_READY") {
    throw new Error("SAMPLE_NOT_READY");
  }
}

/** Stage-gate guard: Bulk order conversion requires BUYER_APPROVED + PASSED FINAL_BULK vote. */
export function assertCanConfirmBulkOrder(input: {
  workflowStatus: string;
  hasBuyerApproval: boolean;
  hasPassedFinalVote: boolean;
}) {
  if (!input.hasBuyerApproval) {
    throw new Error("BUYER_APPROVAL_REQUIRED");
  }
  if (!input.hasPassedFinalVote) {
    throw new Error("FINAL_SHG_VOTE_REQUIRED");
  }
  if (input.workflowStatus !== "FINAL_SHG_APPROVAL_PENDING" && input.workflowStatus !== "BUYER_APPROVED") {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }
}

export async function submitBuyerRequirement(
  input: {
    shgId: string;
    title: string;
    category: Category;
    description: string;
    quantity: number;
    unitLabel: string;
    qualityExpectation: string;
    budgetPaise: number;
    targetDeliveryAt: Date | null;
  },
  actor: AuthUser,
) {
  if (actor.role !== "BUYER") throw new Error("FORBIDDEN");
  if (!input.title.trim() || !input.description.trim()) throw new Error("TITLE_REQUIRED");
  if (input.quantity < 1) throw new Error("INVALID_UNITS");

  const code = `SMP-${Math.floor(1000 + Math.random() * 9000)}`;
  const proposal = await db.$transaction(async (tx) => {
    const created = await tx.sampleProposal.create({
      data: {
        code,
        shgId: input.shgId,
        buyerId: actor.buyerId ?? null,
        title: input.title.trim(),
        category: input.category,
        description: input.description.trim(),
        quantity: input.quantity,
        unitLabel: input.unitLabel.trim() || "pieces",
        qualityExpectation: input.qualityExpectation.trim(),
        budgetPaise: Math.max(0, input.budgetPaise),
        targetDeliveryAt: input.targetDeliveryAt,
        workflowStatus: "BUYER_REQUIREMENT_RECEIVED",
        createdByUserId: actor.id,
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: created.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: "BUYER_REQUIREMENT_SUBMITTED",
        fromStatus: null,
        toStatus: "BUYER_REQUIREMENT_RECEIVED",
        note: `${input.quantity} ${created.unitLabel} · Budget ₹${(input.budgetPaise / 100).toFixed(0)}`,
      },
    });
    return created;
  });

  await audit(actor, "SAMPLE_REQUIREMENT_CREATED", "sample_proposal", proposal.id, {
    code: proposal.code,
    quantity: proposal.quantity,
  });
  return proposal;
}

export async function initiateShgDiscussion(
  input: {
    proposalId: string;
    proposedDesign: string;
    materialDetails: string;
    dimensions: string;
    estimatedUnitCostPaise: number;
    proposedPricePaise: number;
    sampleCostPaise: number;
    productionTimeline: string;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({ where: { id: input.proposalId } });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (
    ![
      "BUYER_REQUIREMENT_RECEIVED",
      "SHG_DISCUSSION_PENDING",
      "SHG_REJECTED",
      "MODIFICATION_REQUESTED",
    ].includes(proposal.workflowStatus)
  ) {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }

  const nextRound =
    proposal.workflowStatus === "SHG_REJECTED" || proposal.workflowStatus === "MODIFICATION_REQUESTED"
      ? proposal.roundNumber + 1
      : proposal.roundNumber;

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        proposedDesign: input.proposedDesign.trim(),
        materialDetails: input.materialDetails.trim(),
        dimensions: input.dimensions.trim(),
        estimatedUnitCostPaise: Math.max(0, input.estimatedUnitCostPaise),
        proposedPricePaise: Math.max(0, input.proposedPricePaise),
        sampleCostPaise: Math.max(0, input.sampleCostPaise),
        productionTimeline: input.productionTimeline.trim(),
        workflowStatus: "SHG_DISCUSSION_PENDING",
        roundNumber: nextRound,
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: "SHG_DISCUSSION_INITIATED",
        fromStatus: proposal.workflowStatus,
        toStatus: "SHG_DISCUSSION_PENDING",
        note: `Proposed ₹${(input.proposedPricePaise / 100).toFixed(2)}/unit · Est. cost ₹${(input.estimatedUnitCostPaise / 100).toFixed(2)}`,
      },
    });
    return row;
  });

  await audit(actor, "SAMPLE_DISCUSSION_INITIATED", "sample_proposal", proposal.id, { nextRound });
  return updated;
}

/** Stage-gate guard: Sample ballot requires OPEN vote, active member, and unexpired deadline. */
export function assertSampleBallotAllowed(input: {
  voteStatus: string;
  closesAt: Date | null;
  memberActive: boolean;
  now?: Date;
}) {
  if (!input.memberActive) {
    throw new Error("MEMBER_INACTIVE");
  }
  if (input.voteStatus !== "OPEN") {
    throw new Error("VOTE_CLOSED");
  }
  const now = input.now ?? new Date();
  if (input.closesAt && input.closesAt.getTime() < now.getTime()) {
    throw new Error("VOTE_EXPIRED");
  }
}

export async function createLeaderSampleProposal(
  input: {
    orderId?: string | null;
    title: string;
    category: Category;
    description: string;
    quantity: number;
    unitLabel: string;
    proposedDesign: string;
    materialDetails: string;
    dimensions: string;
    estimatedUnitCostPaise: number;
    proposedPricePaise: number;
    sampleCostPaise: number;
    productionTimeline: string;
    votingQuestion: string;
    closesAt?: Date | null;
    openVoteNow?: boolean;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER" || !actor.shgId) throw new Error("FORBIDDEN");
  if (!input.title.trim()) throw new Error("TITLE_REQUIRED");
  if (input.quantity < 1) throw new Error("INVALID_UNITS");

  let linkedOrder: { id: string; buyerId: string; code: string } | null = null;
  if (input.orderId) {
    linkedOrder = await db.order.findFirst({
      where: { id: input.orderId, shgId: actor.shgId },
      select: { id: true, buyerId: true, code: true },
    });
    if (!linkedOrder) throw new Error("NOT_FOUND");
  }

  const code = `SMP-${Math.floor(1000 + Math.random() * 9000)}`;
  const openNow = input.openVoteNow !== false;
  const closesAt = input.closesAt ?? new Date(Date.now() + 24 * 3600_000);
  const initialStatus = openNow ? "VOTING_IN_PROGRESS" : "SHG_DISCUSSION_PENDING";

  const proposal = await db.$transaction(async (tx) => {
    const created = await tx.sampleProposal.create({
      data: {
        code,
        shgId: actor.shgId!,
        buyerId: linkedOrder?.buyerId ?? null,
        orderId: linkedOrder?.id ?? null,
        title: input.title.trim(),
        category: input.category,
        description: input.description.trim() || input.title.trim(),
        quantity: input.quantity,
        unitLabel: input.unitLabel.trim() || "pieces",
        budgetPaise: Math.max(0, input.proposedPricePaise),
        proposedDesign: input.proposedDesign.trim(),
        materialDetails: input.materialDetails.trim(),
        dimensions: input.dimensions.trim(),
        estimatedUnitCostPaise: Math.max(0, input.estimatedUnitCostPaise),
        proposedPricePaise: Math.max(0, input.proposedPricePaise),
        sampleCostPaise: Math.max(0, input.sampleCostPaise),
        productionTimeline: input.productionTimeline.trim() || "14 days",
        workflowStatus: initialStatus,
        createdByUserId: actor.id,
      },
    });

    if (openNow) {
      await tx.sampleVote.create({
        data: {
          proposalId: created.id,
          roundNumber: 1,
          voteKind: "PRE_SAMPLE",
          proposalSummary:
            input.votingQuestion.trim() ||
            `Approve sample preparation for ${created.title} (${created.quantity} ${created.unitLabel})?`,
          proposedPricePaise: created.proposedPricePaise,
          quorumPct: 60,
          status: "OPEN",
          openedByUserId: actor.id,
          closesAt,
        },
      });
    }

    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: created.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: openNow ? "LEADER_CREATED_PROPOSAL_AND_OPENED_VOTE" : "LEADER_CREATED_PROPOSAL",
        fromStatus: null,
        toStatus: initialStatus,
        note: linkedOrder ? `Linked to ${linkedOrder.code}` : created.title,
      },
    });
    return created;
  });

  await audit(actor, "SAMPLE_PROPOSAL_CREATED", "sample_proposal", proposal.id, {
    code: proposal.code,
    openNow,
  });
  return proposal;
}

export async function openSampleVote(
  input: {
    proposalId: string;
    voteKind: "PRE_SAMPLE" | "REVISION" | "FINAL_BULK";
    proposalSummary: string;
    quorumPct?: number;
    closesAt?: Date | null;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({
    where: { id: input.proposalId },
    include: { votes: true },
  });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (proposal.votes.some((v) => v.status === "OPEN")) {
    throw new Error("VOTE_ALREADY_OPEN");
  }

  if (input.voteKind === "FINAL_BULK" && proposal.workflowStatus !== "BUYER_APPROVED") {
    throw new Error("BUYER_APPROVAL_REQUIRED");
  }
  if (
    input.voteKind === "PRE_SAMPLE" &&
    !["SHG_DISCUSSION_PENDING", "BUYER_REQUIREMENT_RECEIVED", "SHG_REJECTED"].includes(proposal.workflowStatus)
  ) {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }
  if (
    input.voteKind === "REVISION" &&
    !["MODIFICATION_REQUESTED", "SHG_DISCUSSION_PENDING"].includes(proposal.workflowStatus)
  ) {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }

  const nextStatus =
    input.voteKind === "FINAL_BULK" ? "FINAL_SHG_APPROVAL_PENDING" : "VOTING_IN_PROGRESS";
  const closesAt = input.closesAt ?? new Date(Date.now() + 24 * 3600_000);

  const vote = await db.$transaction(async (tx) => {
    const created = await tx.sampleVote.create({
      data: {
        proposalId: proposal.id,
        roundNumber: proposal.roundNumber,
        voteKind: input.voteKind,
        proposalSummary: input.proposalSummary.trim() || proposal.title,
        proposedPricePaise: proposal.proposedPricePaise,
        quorumPct: input.quorumPct ?? 60,
        status: "OPEN",
        openedByUserId: actor.id,
        closesAt,
      },
    });
    await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: { workflowStatus: nextStatus },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: `OPENED_${input.voteKind}_VOTE`,
        fromStatus: proposal.workflowStatus,
        toStatus: nextStatus,
        note: created.proposalSummary,
      },
    });
    return created;
  });

  await audit(actor, "SAMPLE_VOTE_OPENED", "sample_vote", vote.id, {
    proposalId: proposal.id,
    voteKind: input.voteKind,
  });
  return vote;
}

export async function castSampleBallot(
  input: {
    voteId: string;
    choice: BallotChoice;
    comment?: string;
  },
  actor: AuthUser,
) {
  if (actor.role !== "MEMBER" || !actor.memberId) throw new Error("FORBIDDEN");
  const [vote, member] = await Promise.all([
    db.sampleVote.findUnique({
      where: { id: input.voteId },
      include: { proposal: true },
    }),
    db.member.findUnique({
      where: { id: actor.memberId },
      select: { id: true, active: true, shgId: true },
    }),
  ]);
  if (!vote || !member || vote.proposal.shgId !== actor.shgId || member.shgId !== vote.proposal.shgId) {
    throw new Error("NOT_FOUND");
  }
  assertSampleBallotAllowed({
    voteStatus: vote.status,
    closesAt: vote.closesAt,
    memberActive: member.active,
  });

  const existing = await db.sampleBallot.findUnique({
    where: { voteId_memberId: { voteId: vote.id, memberId: actor.memberId } },
  });
  if (existing) throw new Error("ALREADY_VOTED");

  const ballot = await db.$transaction(async (tx) => {
    const created = await tx.sampleBallot.create({
      data: {
        voteId: vote.id,
        memberId: actor.memberId!,
        choice: input.choice,
        comment: input.comment?.trim() || null,
      },
    });
    await tx.sampleVote.update({
      where: { id: vote.id },
      data: {
        yesCount: input.choice === "YES" ? { increment: 1 } : undefined,
        noCount: input.choice === "NO" ? { increment: 1 } : undefined,
        abstainCount: input.choice === "ABSTAIN" ? { increment: 1 } : undefined,
      },
    });
    return created;
  });

  await audit(actor, "SAMPLE_BALLOT_CAST", "sample_ballot", ballot.id, {
    voteId: vote.id,
    choice: input.choice,
  });
  return ballot;
}

export async function closeSampleVote(voteId: string, actor: AuthUser) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const vote = await db.sampleVote.findUnique({
    where: { id: voteId },
    include: {
      ballots: true,
      proposal: { include: { shg: { include: { members: { where: { active: true } } } } } },
    },
  });
  if (!vote || vote.proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (vote.status !== "OPEN") throw new Error("VOTE_ALREADY_CLOSED");

  const counts: Record<BallotChoice, number> = { YES: 0, NO: 0, ABSTAIN: 0 };
  for (const b of vote.ballots) {
    if (b.choice === "YES" || b.choice === "NO" || b.choice === "ABSTAIN") {
      counts[b.choice] += 1;
    }
  }
  const activeMembers = vote.proposal.shg.activeMembers || vote.proposal.shg.members.length || 1;
  const tally = tallyVote({
    activeMembers,
    quorumPct: vote.quorumPct,
    requiresTwoThirds: vote.voteKind === "FINAL_BULK",
    counts,
  });

  const passed = tally.passed;
  const nextVoteStatus = passed ? "PASSED" : "REJECTED";
  const nextProposalStatus =
    vote.voteKind === "FINAL_BULK"
      ? passed
        ? "FINAL_SHG_APPROVAL_PENDING"
        : "SHG_REJECTED"
      : passed
        ? "SHG_APPROVED"
        : "SHG_REJECTED";

  await db.$transaction(async (tx) => {
    await tx.sampleVote.update({
      where: { id: vote.id },
      data: {
        status: nextVoteStatus,
        yesCount: counts.YES,
        noCount: counts.NO,
        abstainCount: counts.ABSTAIN,
        closedByUserId: actor.id,
        closedAt: new Date(),
      },
    });
    await tx.sampleProposal.update({
      where: { id: vote.proposalId },
      data: {
        workflowStatus: nextProposalStatus,
        ...(passed && vote.voteKind === "REVISION" ? { needsSecondVote: false } : {}),
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: vote.proposalId,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: `CLOSED_${vote.voteKind}_VOTE_${nextVoteStatus}`,
        fromStatus: vote.proposal.workflowStatus,
        toStatus: nextProposalStatus,
        note: `YES ${counts.YES}, NO ${counts.NO}, ABSTAIN ${counts.ABSTAIN} (${tally.reason})`,
      },
    });
  });

  await audit(actor, "SAMPLE_VOTE_CLOSED", "sample_vote", vote.id, {
    status: nextVoteStatus,
    counts,
  });
  return { status: nextVoteStatus, tally };
}

export async function assignSamplePreparation(
  input: {
    proposalId: string;
    memberIds: string[];
    notes?: string;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({
    where: { id: input.proposalId },
    include: { votes: true },
  });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");

  const hasPassedPreVote = proposal.votes.some(
    (v) => (v.voteKind === "PRE_SAMPLE" || v.voteKind === "REVISION") && v.status === "PASSED",
  );
  assertCanStartSamplePrep({
    workflowStatus: proposal.workflowStatus,
    needsSecondVote: proposal.needsSecondVote,
    hasPassedPreVote,
  });

  if (input.memberIds.length === 0) throw new Error("MEMBER_REQUIRED");

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        assignedMemberIds: input.memberIds.join(","),
        samplePrepNotes: input.notes?.trim() || proposal.samplePrepNotes,
        workflowStatus: "SAMPLE_PREPARATION_IN_PROGRESS",
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: "ASSIGNED_SAMPLE_PREPARATION",
        fromStatus: proposal.workflowStatus,
        toStatus: "SAMPLE_PREPARATION_IN_PROGRESS",
        note: `Assigned ${input.memberIds.length} member(s)`,
      },
    });
    return row;
  });

  await audit(actor, "SAMPLE_PREP_ASSIGNED", "sample_proposal", proposal.id, {
    memberCount: input.memberIds.length,
  });
  return updated;
}

export async function updateSamplePreparation(
  input: {
    proposalId: string;
    sampleSpecs: string;
    sampleCostPaise: number;
    samplePrepNotes: string;
    photoUrl?: string;
    markReady: boolean;
  },
  actor: AuthUser,
) {
  if (actor.role !== "LEADER" && actor.role !== "MEMBER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({ where: { id: input.proposalId } });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (!["SAMPLE_PREPARATION_IN_PROGRESS", "SAMPLE_READY"].includes(proposal.workflowStatus)) {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }

  let photos: string[] = [];
  try {
    photos = JSON.parse(proposal.samplePhotos || "[]") as string[];
  } catch {
    photos = [];
  }
  if (input.photoUrl && input.photoUrl.trim()) {
    photos = [...photos, input.photoUrl.trim()].slice(-5);
  }

  const nextStatus = input.markReady ? "SAMPLE_READY" : "SAMPLE_PREPARATION_IN_PROGRESS";

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        sampleSpecs: input.sampleSpecs.trim() || proposal.sampleSpecs,
        sampleCostPaise: Math.max(0, input.sampleCostPaise),
        samplePrepNotes: input.samplePrepNotes.trim() || proposal.samplePrepNotes,
        samplePhotos: JSON.stringify(photos),
        workflowStatus: nextStatus,
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: input.markReady ? "SAMPLE_MARKED_READY" : "SAMPLE_PROGRESS_UPDATED",
        fromStatus: proposal.workflowStatus,
        toStatus: nextStatus,
        note: `Sample cost ₹${(Math.max(0, input.sampleCostPaise) / 100).toFixed(2)}`,
      },
    });
    return row;
  });

  await audit(actor, "SAMPLE_PREP_UPDATED", "sample_proposal", proposal.id, { nextStatus });
  return updated;
}

export async function submitSampleToBuyer(proposalId: string, actor: AuthUser) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({
    where: { id: proposalId },
    include: { votes: true },
  });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");

  const hasPassedPreVote = proposal.votes.some(
    (v) => (v.voteKind === "PRE_SAMPLE" || v.voteKind === "REVISION") && v.status === "PASSED",
  );
  assertCanSubmitSampleToBuyer({
    workflowStatus: proposal.workflowStatus,
    hasPassedPreVote,
  });

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        workflowStatus: "BUYER_REVIEW_PENDING",
        sampleSubmittedAt: new Date(),
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: "SAMPLE_SUBMITTED_TO_BUYER",
        fromStatus: proposal.workflowStatus,
        toStatus: "BUYER_REVIEW_PENDING",
        note: `Submitted at ₹${(proposal.proposedPricePaise / 100).toFixed(2)}/${proposal.unitLabel}`,
      },
    });
    return row;
  });

  await audit(actor, "SAMPLE_SUBMITTED_TO_BUYER", "sample_proposal", proposal.id, {});
  return updated;
}

export async function buyerReviewSample(
  input: {
    proposalId: string;
    decision: "APPROVE" | "MODIFY" | "REJECT";
    feedback: string;
    suggestedPricePaise?: number | null;
    needsSecondVote?: boolean;
  },
  actor: AuthUser,
) {
  if (actor.role !== "BUYER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({ where: { id: input.proposalId } });
  if (!proposal || (proposal.buyerId && proposal.buyerId !== actor.buyerId)) {
    throw new Error("NOT_FOUND");
  }
  if (!["SAMPLE_SUBMITTED_TO_BUYER", "BUYER_REVIEW_PENDING"].includes(proposal.workflowStatus)) {
    throw new Error("INVALID_WORKFLOW_STAGE");
  }

  const nextStatus: SampleWorkflowStatus =
    input.decision === "APPROVE"
      ? "BUYER_APPROVED"
      : input.decision === "MODIFY"
        ? "MODIFICATION_REQUESTED"
        : "SHG_REJECTED";

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        workflowStatus: nextStatus,
        buyerFeedback: input.feedback.trim(),
        buyerSuggestedPricePaise: input.suggestedPricePaise ?? null,
        buyerReviewedAt: new Date(),
        needsSecondVote: input.decision === "MODIFY" ? Boolean(input.needsSecondVote ?? true) : false,
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: `BUYER_${input.decision}`,
        fromStatus: proposal.workflowStatus,
        toStatus: nextStatus,
        note: input.feedback.trim() || `Buyer decision: ${input.decision}`,
      },
    });
    return row;
  });

  await audit(actor, "BUYER_SAMPLE_REVIEWED", "sample_proposal", proposal.id, {
    decision: input.decision,
  });
  return updated;
}

export async function confirmBulkOrderFromProposal(proposalId: string, actor: AuthUser) {
  if (actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const proposal = await db.sampleProposal.findUnique({
    where: { id: proposalId },
    include: { votes: true },
  });
  if (!proposal || proposal.shgId !== actor.shgId) throw new Error("NOT_FOUND");
  if (proposal.orderId) throw new Error("ORDER_ALREADY_CREATED");

  const hasBuyerApproval = Boolean(proposal.buyerReviewedAt) && proposal.workflowStatus === "FINAL_SHG_APPROVAL_PENDING";
  const hasPassedFinalVote = proposal.votes.some(
    (v) => v.voteKind === "FINAL_BULK" && v.status === "PASSED",
  );
  assertCanConfirmBulkOrder({
    workflowStatus: proposal.workflowStatus,
    hasBuyerApproval,
    hasPassedFinalVote,
  });

  const policy = await db.policy.findUnique({ where: { id: "singleton" } });
  const feePct = policy?.feePct ?? 5;
  const totalUnitCost = Math.max(100, proposal.estimatedUnitCostPaise || Math.round(proposal.proposedPricePaise * 0.8));
  const materialPaise = Math.round(totalUnitCost * proposal.quantity * 0.55);
  const labourPaise = Math.round(totalUnitCost * proposal.quantity * 0.45);
  const q = computeQuote({
    materialPaise,
    labourPaise,
    transportPaise: 0,
    marginPct: 20,
    feePct,
  });

  let fallbackBuyerId = proposal.buyerId;
  if (!fallbackBuyerId) {
    const firstBuyer = await db.buyer.findFirst({ select: { id: true } });
    if (!firstBuyer) throw new Error("NOT_FOUND");
    fallbackBuyerId = firstBuyer.id;
  }

  const orderCode = `ORD-${Math.floor(1000 + Math.random() * 9000)}`;
  const dueAt = proposal.targetDeliveryAt ?? new Date(Date.now() + 21 * 86400_000);

  const result = await db.$transaction(async (tx) => {
    const order = await tx.order.create({
      data: {
        code: orderCode,
        shgId: proposal.shgId,
        buyerId: fallbackBuyerId!,
        title: proposal.title,
        category: proposal.category,
        units: proposal.quantity,
        unitLabel: proposal.unitLabel,
        dueAt,
        status: "VOTE_PASSED",
        sampleStatus: "APPROVED",
        sampleApprovedAt: proposal.buyerReviewedAt ?? new Date(),
        marginPct: q.marginPct,
        feePct: q.feePct,
        pricePaise: q.pricePaise,
        feePaise: q.feePaise,
        totalPaise: q.totalPaise,
      },
    });
    await tx.quote.create({
      data: {
        orderId: order.id,
        materialPaise: q.materialPaise,
        labourPaise: q.labourPaise,
        transportPaise: q.transportPaise,
        marginPct: q.marginPct,
        marginPaise: q.marginPaise,
        pricePaise: q.pricePaise,
        feePct: q.feePct,
        feePaise: q.feePaise,
        totalPaise: q.totalPaise,
        formula: q.formula,
      },
    });
    await tx.vote.create({
      data: {
        orderId: order.id,
        quorumPct: 60,
        requiresTwoThirds: true,
        closesAt: new Date(),
        status: "PASSED",
        closedAt: new Date(),
        reason: `Confirmed via Sample Proposal ${proposal.code}`,
      },
    });
    await tx.sampleProposal.update({
      where: { id: proposal.id },
      data: {
        orderId: order.id,
        workflowStatus: "BULK_ORDER_CONFIRMED",
      },
    });
    await tx.sampleWorkflowLog.create({
      data: {
        proposalId: proposal.id,
        actorUserId: actor.id,
        actorRole: actor.role,
        actorName: actor.displayName,
        action: "BULK_ORDER_CONFIRMED",
        fromStatus: proposal.workflowStatus,
        toStatus: "BULK_ORDER_CONFIRMED",
        note: `Created Bulk Order ${order.code}`,
      },
    });
    return order;
  });

  await audit(actor, "SAMPLE_CONFIRMED_TO_ORDER", "order", result.id, {
    proposalId: proposal.id,
    orderCode: result.code,
  });
  return result;
}
