"use server";

import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { errorCode, flashUrl } from "@/lib/flash";
import { rupeesToPaise } from "@/lib/money";
import {
  castBallot,
  flagTaskDispute,
  recordTaskUpdate,
  requestHandoff,
  respondHandoff,
} from "@/lib/services/orders";
import type { BallotChoice } from "@/lib/types";

export async function submitUnitsAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const orderId = String(formData.get("orderId") ?? "");
  const units = Number(formData.get("units") ?? 0);
  const clientId = String(formData.get("clientId") || randomUUID());
  let target: string;
  try {
    if (!user.memberId) throw new Error("NOT_FOUND");
    await recordTaskUpdate({ memberId: user.memberId, orderId, units, clientId }, user);
    target = flashUrl("/member/update", { ok: "saved" });
  } catch (error) {
    target = flashUrl("/member/update", { err: errorCode(error) });
  }
  redirect(target);
}

export async function voteAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const orderId = String(formData.get("orderId") ?? "");
  const choice = String(formData.get("choice") ?? "ABSTAIN") as BallotChoice;
  let target: string;
  try {
    if (!user.memberId) throw new Error("NOT_FOUND");
    await castBallot(user.memberId, orderId, choice, user);
    target = flashUrl("/member/vote", { ok: "recorded" });
  } catch (error) {
    target = flashUrl("/member/vote", { err: errorCode(error) });
  }
  redirect(target);
}

export async function requestHandoffAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const orderId = String(formData.get("orderId") ?? "");
  const toMemberId = String(formData.get("toMemberId") ?? "");
  const units = Number(formData.get("units") ?? 0);
  let target: string;
  try {
    if (!user.memberId) throw new Error("NOT_FOUND");
    await requestHandoff({ orderId, fromMemberId: user.memberId, toMemberId, units }, user);
    target = flashUrl("/member/handoff", { ok: "sent" });
  } catch (error) {
    target = flashUrl("/member/handoff", { err: errorCode(error) });
  }
  redirect(target);
}

export async function respondHandoffAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  const handoffId = String(formData.get("handoffId") ?? "");
  const accept = formData.get("accept") === "1";
  let target: string;
  try {
    await respondHandoff(handoffId, accept, user);
    target = flashUrl("/member/handoff", { ok: accept ? "accepted" : "declined" });
  } catch (error) {
    target = flashUrl("/member/handoff", { err: errorCode(error) });
  }
  redirect(target);
}


export async function recordShgDepositAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  let target: string;
  try {
    if (!user.memberId || !user.shgId) throw new Error("NOT_FOUND");
    const amountRupees = String(formData.get("amount") ?? "0").trim();
    const amountPaise = rupeesToPaise(amountRupees);
    if (amountPaise <= 0) throw new Error("AMOUNT_INVALID");

    const method =
      String(formData.get("method") ?? "UPI_QR") === "BANK_TRANSFER"
        ? "BANK_TRANSFER"
        : "UPI_QR";
    const reference =
      String(formData.get("reference") ?? "").trim() ||
      `DEP-${Date.now().toString().slice(-6)}`;
    const note = String(formData.get("note") ?? "").trim() || null;

    const deposit = await db.$transaction(async (tx) => {
      const created = await tx.shgDeposit.create({
        data: {
          shgId: user.shgId!,
          memberId: user.memberId!,
          amountPaise,
          method,
          reference,
          note,
        },
      });
      await tx.ledgerEvent.create({
        data: {
          shgId: user.shgId!,
          memberId: user.memberId!,
          kind: "SHG_DEPOSIT",
          amountPaise,
          memo: note ? `${method} (${reference}): ${note}` : `${method} (${reference})`,
          createdBy: user.id,
        },
      });
      return created;
    });

    await audit(user, "SHG_DEPOSIT_RECORDED", "shg_deposit", deposit.id, {
      amountPaise,
      method,
      reference,
    });

    target = flashUrl("/member/pay", { ok: "saved" });
  } catch (error) {
    target = flashUrl("/member/pay", { err: errorCode(error) });
  }
  redirect(target);
}


export async function flagTaskDisputeAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  let target: string;
  try {
    const taskUpdateId = String(formData.get("taskUpdateId") ?? "");
    const reason = String(formData.get("reason") ?? "");
    await flagTaskDispute({ taskUpdateId, reason, actor: user });
    target = flashUrl("/member/tasks", { ok: "saved" });
  } catch (error) {
    target = flashUrl("/member/tasks", { err: errorCode(error) });
  }
  redirect(target);
}

/** Member updates their own skill / training module progress. */
export async function updateTrainingProgressAction(formData: FormData): Promise<void> {
  const user = await requireRole("MEMBER");
  let target: string;
  try {
    if (!user.memberId) throw new Error("NOT_FOUND");
    const moduleKey = String(formData.get("moduleKey") ?? "").trim();
    const title = String(formData.get("title") ?? "").trim();
    const category = String(formData.get("category") ?? "SKILL").trim();
    const statusRaw = String(formData.get("status") ?? "COMPLETED").toUpperCase();
    const status = ["NOT_STARTED", "IN_PROGRESS", "COMPLETED"].includes(statusRaw)
      ? statusRaw
      : "COMPLETED";
    if (!moduleKey || !title) throw new Error("TITLE_REQUIRED");

    await db.memberTraining.upsert({
      where: { memberId_moduleKey: { memberId: user.memberId, moduleKey } },
      update: {
        status,
        completedAt: status === "COMPLETED" ? new Date() : null,
      },
      create: {
        memberId: user.memberId,
        moduleKey,
        title,
        category,
        status,
        completedAt: status === "COMPLETED" ? new Date() : null,
      },
    });
    revalidatePath("/member");
    target = flashUrl("/member", { ok: "saved" });
  } catch (error) {
    target = flashUrl("/member", { err: errorCode(error) });
  }
  redirect(target);
}
