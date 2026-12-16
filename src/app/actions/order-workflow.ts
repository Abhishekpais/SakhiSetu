"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { errorCode, flashUrl } from "@/lib/flash";
import { rupeesToPaise } from "@/lib/money";
import {
  respondNegotiationOffer,
  submitOrderNegotiationOffer,
} from "@/lib/services/ai-negotiation";
import {
  assignOrderSampleTasks,
  buyerReviewOrderSampleVersion,
  castOrderDecisionBallot,
  closeOrderDecisionVote,
  openOrderDecisionVote,
  recordSampleTaskProgress,
  submitOrderSampleToBuyer,
} from "@/lib/services/order-workflow";
import type { BallotChoice } from "@/lib/types";

function revalidateOrderRoutes(orderId: string) {
  revalidatePath(`/leader/orders/${orderId}`);
  revalidatePath(`/buyer/orders/${orderId}`);
  revalidatePath("/leader/orders");
  revalidatePath("/buyer/orders");
  revalidatePath("/member/vote");
  revalidatePath("/member/tasks");
  revalidatePath("/member");
}

export async function openDecisionVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const kindRaw = String(formData.get("kind") ?? "SAMPLE_PREP").toUpperCase();
    const kind = kindRaw === "FINAL_APPROVAL" ? "FINAL_APPROVAL" : "SAMPLE_PREP";
    const closesAtRaw = String(formData.get("closesAt") ?? "").trim();
    const closesAt = closesAtRaw ? new Date(closesAtRaw) : null;

    await openOrderDecisionVote(
      {
        orderId,
        kind,
        question: String(formData.get("question") ?? ""),
        closesAt: closesAt && !Number.isNaN(closesAt.getTime()) ? closesAt : null,
      },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(`/leader/messages?orderId=${encodeURIComponent(orderId)}&purpose=sample_vote`, { ok: "voteOpened" });
  } catch (error) {
    target = flashUrl(`/leader/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function castDecisionBallotAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const choiceRaw = String(formData.get("choice") ?? "ABSTAIN").toUpperCase();
    const choice = (["YES", "NO", "ABSTAIN"].includes(choiceRaw) ? choiceRaw : "ABSTAIN") as BallotChoice;
    await castOrderDecisionBallot(
      { voteId: String(formData.get("voteId") ?? ""), choice },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl("/member/vote", { ok: "recorded" });
  } catch (error) {
    target = flashUrl("/member/vote", { err: errorCode(error) });
  }
  redirect(target);
}

export async function closeDecisionVoteAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await closeOrderDecisionVote(String(formData.get("voteId") ?? ""), user);
    revalidateOrderRoutes(orderId);
    target = flashUrl(`/leader/orders/${orderId}`, { ok: "voteClosed" });
  } catch (error) {
    target = flashUrl(`/leader/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function assignSampleTasksAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const memberIds = formData
      .getAll("memberIds")
      .map((v) => String(v).trim())
      .filter(Boolean);
    const unitsPerMember = Math.max(1, Math.round(Number(formData.get("unitsPerMember") ?? 1) || 1));
    const deadlineRaw = String(formData.get("deadlineAt") ?? "").trim();
    const deadlineAt = deadlineRaw ? new Date(deadlineRaw) : null;

    await assignOrderSampleTasks(
      {
        orderId,
        memberIds,
        unitsPerMember,
        specs: String(formData.get("specs") ?? ""),
        materialCostPaise: rupeesToPaise(String(formData.get("materialCost") ?? "0")),
        deadlineAt: deadlineAt && !Number.isNaN(deadlineAt.getTime()) ? deadlineAt : null,
      },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(`/leader/orders/${orderId}`, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(`/leader/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function updateSampleTaskAction(formData: FormData): Promise<void> {
  const user = await requireRole(["LEADER", "MEMBER"]);
  const orderId = String(formData.get("orderId") ?? "");
  const returnTo = user.role === "MEMBER" ? "/member/tasks" : `/leader/orders/${orderId}`;
  let target: string;
  try {
    const memberId =
      user.role === "MEMBER"
        ? user.memberId ?? ""
        : String(formData.get("memberId") ?? "");
    const completedUnits = Math.max(0, Math.round(Number(formData.get("completedUnits") ?? 0) || 0));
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

    await recordSampleTaskProgress(
      {
        orderId,
        memberId,
        completedUnits,
        specs: String(formData.get("specs") ?? ""),
        materialCostPaise: rupeesToPaise(String(formData.get("materialCost") ?? "0")),
        photoUrl: photoUrlRaw || undefined,
        notes: String(formData.get("notes") ?? ""),
      },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(returnTo, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(returnTo, { err: errorCode(error) });
  }
  redirect(target);
}

export async function submitOrderSampleAction(formData: FormData): Promise<void> {
  const user = await requireRole("LEADER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    await submitOrderSampleToBuyer(orderId, user);
    revalidateOrderRoutes(orderId);
    target = flashUrl(`/leader/orders/${orderId}`, { ok: "sampleSent" });
  } catch (error) {
    target = flashUrl(`/leader/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function buyerReviewSampleVersionAction(formData: FormData): Promise<void> {
  const user = await requireRole("BUYER");
  const orderId = String(formData.get("orderId") ?? "");
  let target: string;
  try {
    const decisionRaw = String(formData.get("decision") ?? "APPROVE").toUpperCase();
    const decision = (["APPROVE", "MODIFY", "REJECT"].includes(decisionRaw)
      ? decisionRaw
      : "APPROVE") as "APPROVE" | "MODIFY" | "REJECT";
    await buyerReviewOrderSampleVersion(
      {
        orderId,
        decision,
        feedback: String(formData.get("feedback") ?? ""),
      },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(`/buyer/orders/${orderId}`, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(`/buyer/orders/${orderId}`, { err: errorCode(error) });
  }
  redirect(target);
}

export async function submitNegotiationOfferAction(formData: FormData): Promise<void> {
  const user = await requireRole(["BUYER", "LEADER"]);
  const orderId = String(formData.get("orderId") ?? "");
  const base = user.role === "BUYER" ? `/buyer/orders/${orderId}` : `/leader/orders/${orderId}`;
  let target: string;
  try {
    await submitOrderNegotiationOffer(
      {
        orderId,
        amountPaise: rupeesToPaise(String(formData.get("amount") ?? "0")),
        materialPaise: rupeesToPaise(String(formData.get("material") ?? "0")),
        labourPaise: rupeesToPaise(String(formData.get("labour") ?? "0")),
        packagingPaise: rupeesToPaise(String(formData.get("packaging") ?? "0")),
        transportPaise: rupeesToPaise(String(formData.get("transport") ?? "0")),
        otherPaise: rupeesToPaise(String(formData.get("other") ?? "0")),
        wastagePct: Number(formData.get("wastagePct") ?? 0) || 0,
        marginPct: Number(formData.get("marginPct") ?? 20) || 20,
      },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(base, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(base, { err: errorCode(error) });
  }
  redirect(target);
}

export async function respondNegotiationOfferAction(formData: FormData): Promise<void> {
  const user = await requireRole(["BUYER", "LEADER"]);
  const orderId = String(formData.get("orderId") ?? "");
  const base = user.role === "BUYER" ? `/buyer/orders/${orderId}` : `/leader/orders/${orderId}`;
  let target: string;
  try {
    const decision = String(formData.get("decision") ?? "ACCEPT").toUpperCase() === "REJECT" ? "REJECT" : "ACCEPT";
    await respondNegotiationOffer(
      { offerId: String(formData.get("offerId") ?? ""), decision },
      user,
    );
    revalidateOrderRoutes(orderId);
    target = flashUrl(base, { ok: "recordSaved" });
  } catch (error) {
    target = flashUrl(base, { err: errorCode(error) });
  }
  redirect(target);
}
