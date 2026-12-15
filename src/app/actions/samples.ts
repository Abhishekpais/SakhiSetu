"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorCode, flashUrl } from "@/lib/flash";
import { rupeesToPaise } from "@/lib/money";
import {
  assignSamplePreparation,
  buyerReviewSample,
  castSampleBallot,
  closeSampleVote,
  confirmBulkOrderFromProposal,
  createLeaderSampleProposal,
  initiateShgDiscussion,
  openSampleVote,
  submitBuyerRequirement,
  submitSampleToBuyer,
  updateSamplePreparation,
} from "@/lib/services/sample-workflow";
import type { BallotChoice, Category } from "@/lib/types";

function revalidateAllSampleViews() {
  revalidatePath("/leader/samples");
  revalidatePath("/member/samples");
  revalidatePath("/member/vote");
  revalidatePath("/buyer/samples");
  revalidatePath("/leader");
  revalidatePath("/member");
  revalidatePath("/buyer");
  revalidatePath("/ops");
}

export async function createLeaderProposalAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const categoryRaw = String(formData.get("category") ?? "GARMENTS").toUpperCase();
    const category = (["GARMENTS", "FOOD", "HANDICRAFTS"].includes(categoryRaw)
      ? categoryRaw
      : "GARMENTS") as Category;
    const closesAtRaw = String(formData.get("closesAt") ?? "").trim();
    const closesAt = closesAtRaw ? new Date(closesAtRaw) : null;
    const orderIdRaw = String(formData.get("orderId") ?? "").trim();

    await createLeaderSampleProposal(
      {
        orderId: orderIdRaw || null,
        title: String(formData.get("title") ?? ""),
        category,
        description: String(formData.get("description") ?? ""),
        quantity: Math.max(1, Math.round(Number(formData.get("quantity") ?? 1) || 1)),
        unitLabel: String(formData.get("unitLabel") ?? "pieces"),
        proposedDesign: String(formData.get("proposedDesign") ?? ""),
        materialDetails: String(formData.get("materialDetails") ?? ""),
        dimensions: String(formData.get("dimensions") ?? ""),
        estimatedUnitCostPaise: rupeesToPaise(String(formData.get("estimatedUnitCost") ?? "0")),
        proposedPricePaise: rupeesToPaise(String(formData.get("proposedPrice") ?? "0")),
        sampleCostPaise: rupeesToPaise(String(formData.get("sampleCost") ?? "0")),
        productionTimeline: String(formData.get("productionTimeline") ?? ""),
        votingQuestion: String(formData.get("votingQuestion") ?? ""),
        closesAt: closesAt && !Number.isNaN(closesAt.getTime()) ? closesAt : null,
        openVoteNow: String(formData.get("openVoteNow") ?? "1") === "1",
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "voteOpened" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function submitBuyerRequirementAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  let target: string;
  try {
    const wantedShgId = String(formData.get("shgId") ?? "").trim();
    const shg = wantedShgId
      ? await db.shg.findUnique({ where: { id: wantedShgId } })
      : await db.shg.findFirst({ orderBy: { createdAt: "asc" } });
    if (!shg) throw new Error("NOT_FOUND");

    const dueRaw = String(formData.get("targetDeliveryAt") ?? "").trim();
    const targetDeliveryAt = dueRaw ? new Date(dueRaw) : null;
    const categoryRaw = String(formData.get("category") ?? "GARMENTS").toUpperCase();
    const category = (["GARMENTS", "FOOD", "HANDICRAFTS"].includes(categoryRaw)
      ? categoryRaw
      : "GARMENTS") as Category;

    await submitBuyerRequirement(
      {
        shgId: shg.id,
        title: String(formData.get("title") ?? ""),
        category,
        description: String(formData.get("description") ?? ""),
        quantity: Math.max(1, Math.round(Number(formData.get("quantity") ?? 1) || 1)),
        unitLabel: String(formData.get("unitLabel") ?? "pieces"),
        qualityExpectation: String(formData.get("qualityExpectation") ?? ""),
        budgetPaise: rupeesToPaise(String(formData.get("budget") ?? "0")),
        targetDeliveryAt:
          targetDeliveryAt && !Number.isNaN(targetDeliveryAt.getTime()) ? targetDeliveryAt : null,
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/buyer/samples", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/buyer/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function initiateShgDiscussionAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    await initiateShgDiscussion(
      {
        proposalId: String(formData.get("proposalId") ?? ""),
        proposedDesign: String(formData.get("proposedDesign") ?? ""),
        materialDetails: String(formData.get("materialDetails") ?? ""),
        dimensions: String(formData.get("dimensions") ?? ""),
        estimatedUnitCostPaise: rupeesToPaise(String(formData.get("estimatedUnitCost") ?? "0")),
        proposedPricePaise: rupeesToPaise(String(formData.get("proposedPrice") ?? "0")),
        sampleCostPaise: rupeesToPaise(String(formData.get("sampleCost") ?? "0")),
        productionTimeline: String(formData.get("productionTimeline") ?? ""),
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function openSampleVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const kindRaw = String(formData.get("voteKind") ?? "PRE_SAMPLE").toUpperCase();
    const voteKind = (["PRE_SAMPLE", "REVISION", "FINAL_BULK"].includes(kindRaw)
      ? kindRaw
      : "PRE_SAMPLE") as "PRE_SAMPLE" | "REVISION" | "FINAL_BULK";

    const closesAtRaw = String(formData.get("closesAt") ?? "").trim();
    const closesAt = closesAtRaw ? new Date(closesAtRaw) : null;

    await openSampleVote(
      {
        proposalId: String(formData.get("proposalId") ?? ""),
        voteKind,
        proposalSummary: String(formData.get("proposalSummary") ?? ""),
        quorumPct: Number(formData.get("quorumPct") ?? 60) || 60,
        closesAt: closesAt && !Number.isNaN(closesAt.getTime()) ? closesAt : null,
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "voteOpened" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function castSampleBallotAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const returnToRaw = String(formData.get("returnTo") ?? "").trim();
  const returnTo = returnToRaw === "/member/vote" ? "/member/vote" : "/member/samples";
  let target: string;
  try {
    const choiceRaw = String(formData.get("choice") ?? "ABSTAIN").toUpperCase();
    const choice = (["YES", "NO", "ABSTAIN"].includes(choiceRaw) ? choiceRaw : "ABSTAIN") as BallotChoice;
    await castSampleBallot(
      {
        voteId: String(formData.get("voteId") ?? ""),
        choice,
        comment: String(formData.get("comment") ?? ""),
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl(returnTo, { ok: "recorded" });
  } catch (error) {
    target = flashUrl(returnTo, { err: errorCode(error) });
  }
  redirect(target);
}

export async function closeSampleVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    await closeSampleVote(String(formData.get("voteId") ?? ""), user);
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "voteClosed" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function assignSamplePrepAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const memberIds = formData
      .getAll("memberIds")
      .map((v) => String(v).trim())
      .filter(Boolean);
    await assignSamplePreparation(
      {
        proposalId: String(formData.get("proposalId") ?? ""),
        memberIds,
        notes: String(formData.get("notes") ?? ""),
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function updateSamplePrepAction(formData: FormData): Promise<void> {
  const user = await requireRole(["LEADER", "MEMBER"]);
  const returnTo = user.role === "MEMBER" ? "/member/samples" : "/leader/samples";
  let target: string;
  try {
    const photoUrlRaw = String(formData.get("photoUrl") ?? "").trim();
    if (
      photoUrlRaw &&
      !(
        photoUrlRaw.startsWith("data:image/") ||
        photoUrlRaw.startsWith("/images/") ||
        photoUrlRaw.startsWith("https://")
      )
    ) {
      throw new Error("INVALID_IMAGE");
    }
    if (photoUrlRaw.length > 2_000_000) throw new Error("INVALID_IMAGE");

    await updateSamplePreparation(
      {
        proposalId: String(formData.get("proposalId") ?? ""),
        sampleSpecs: String(formData.get("sampleSpecs") ?? ""),
        sampleCostPaise: rupeesToPaise(String(formData.get("sampleCost") ?? "0")),
        samplePrepNotes: String(formData.get("samplePrepNotes") ?? ""),
        photoUrl: photoUrlRaw || undefined,
        markReady: String(formData.get("markReady") ?? "") === "1",
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl(returnTo, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(returnTo, { err: errorCode(error) });
  }
  redirect(target);
}

export async function submitSampleToBuyerAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    await submitSampleToBuyer(String(formData.get("proposalId") ?? ""), user);
    revalidateAllSampleViews();
    target = flashUrl("/leader/samples", { ok: "sampleSent" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function buyerReviewSampleAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  let target: string;
  try {
    const decisionRaw = String(formData.get("decision") ?? "APPROVE").toUpperCase();
    const decision = (["APPROVE", "MODIFY", "REJECT"].includes(decisionRaw)
      ? decisionRaw
      : "APPROVE") as "APPROVE" | "MODIFY" | "REJECT";
    const suggestedRaw = String(formData.get("suggestedPrice") ?? "").trim();
    const suggestedPricePaise = suggestedRaw ? rupeesToPaise(suggestedRaw) : null;

    await buyerReviewSample(
      {
        proposalId: String(formData.get("proposalId") ?? ""),
        decision,
        feedback: String(formData.get("feedback") ?? ""),
        suggestedPricePaise,
        needsSecondVote: String(formData.get("needsSecondVote") ?? "1") === "1",
      },
      user,
    );
    revalidateAllSampleViews();
    target = flashUrl("/buyer/samples", { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl("/buyer/samples", { err: errorCode(error) });
  }
  redirect(target);
}

export async function confirmBulkOrderFromProposalAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  let target: string;
  try {
    const order = await confirmBulkOrderFromProposal(
      String(formData.get("proposalId") ?? ""),
      user,
    );
    revalidateAllSampleViews();
    revalidatePath("/leader/orders");
    target = flashUrl(`/leader/orders/${order.id}`, { ok: "orderCreated" });
  } catch (error) {
    target = flashUrl("/leader/samples", { err: errorCode(error) });
  }
  redirect(target);
}
