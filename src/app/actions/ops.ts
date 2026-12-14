"use server";

import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { errorCode, flashUrl } from "@/lib/flash";
import { db } from "@/lib/db";
import { rupeesToPaise } from "@/lib/money";
import { hashPin, generateTemporaryPin } from "@/lib/pin";
import { approveRequest, requestPinReset, requestPolicyChange } from "@/lib/services/resets";
import { requestOpsRuling } from "@/lib/services/disputes";
import { confirmPayout } from "@/lib/services/money";
import { exotel } from "@/integrations/exotel";
import { speech } from "@/integrations/sarvam";
import { payments } from "@/integrations/razorpay";
import { payouts } from "@/integrations/razorpayx";
import { companionModel } from "@/integrations/companion";
import { hasTwilioSms } from "@/integrations/twilio";
import { audit } from "@/lib/audit";

export async function requestResetAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  const userId = String(formData.get("userId") ?? "");
  let target: string;
  try {
    const result = await requestPinReset(userId, user);
    target = flashUrl("/ops/resets", { ok: result.needsSecondApproval ? "resetNeedsApproval" : "resetQueued" });
  } catch (error) {
    target = flashUrl("/ops/resets", { err: errorCode(error) });
  }
  redirect(target);
}

export async function approveAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  const approvalId = String(formData.get("approvalId") ?? "");
  const back = String(formData.get("back") ?? "/ops/resets");
  let target: string;
  try {
    await approveRequest(approvalId, user);
    target = flashUrl(back, { ok: "approved" });
  } catch (error) {
    target = flashUrl(back, { err: errorCode(error) });
  }
  redirect(target);
}

export async function savePolicyAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  let target: string;
  try {
    const values = {
      feePct: Number(formData.get("feePct") ?? 5),
      quorumPct: Number(formData.get("quorumPct") ?? 60),
      voteWindowHours: Number(formData.get("voteWindowHours") ?? 24),
      valueLimitPaise: rupeesToPaise(String(formData.get("valueLimit") ?? "50000")),
      marginPct: Number(formData.get("marginPct") ?? 20),
    };
    if (
      !Number.isInteger(values.feePct) ||
      values.feePct < 0 ||
      values.feePct > 30 ||
      values.quorumPct < 1 ||
      values.quorumPct > 100 ||
      values.voteWindowHours < 1 ||
      values.voteWindowHours > 168
    ) {
      throw new Error("NOT_ALLOWED");
    }
    await requestPolicyChange(values, user);
    target = flashUrl("/ops/policy", { ok: "policyPending" });
  } catch (error) {
    target = flashUrl("/ops/policy", { err: errorCode(error) });
  }
  redirect(target);
}

export async function onboardShgAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  let target: string;
  try {
    const code = String(formData.get("code") ?? "").trim().toUpperCase();
    const name = String(formData.get("name") ?? "").trim();
    const village = String(formData.get("village") ?? "").trim();
    const bankAccount = String(formData.get("bankAccount") ?? "").trim();
    const bankIfsc = String(formData.get("bankIfsc") ?? "").trim().toUpperCase();
    if (!code || !name || !/^\d{9,18}$/.test(bankAccount) || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankIfsc)) {
      throw new Error("TITLE_REQUIRED");
    }
    await db.shg.create({
      data: { code, name, village, bankAccount: `••••${bankAccount.slice(-4)}`, bankIfsc, activeMembers: 0 },
    });
    await audit(user, "SHG_ONBOARDED", "shg", code);
    target = flashUrl("/ops/onboarding", { ok: "shgCreated" });
  } catch (error) {
    target = flashUrl("/ops/onboarding", { err: errorCode(error) });
  }
  redirect(target);
}

export async function onboardLeaderAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  let target: string;
  try {
    const shgId = String(formData.get("shgId") ?? "");
    const name = String(formData.get("name") ?? "").trim();
    const phone = String(formData.get("phone") ?? "").trim();
    const memberNo = Number(formData.get("memberNo") ?? 0);
    const shg = await db.shg.findUnique({ where: { id: shgId } });
    if (!shg || !name || !/^\d{10}$/.test(phone) || memberNo <= 0) throw new Error("TITLE_REQUIRED");

    const loginId = `${shg.code}-${String(memberNo).padStart(2, "0")}`;
    const temporary = generateTemporaryPin(6);
    const user_ = await db.user.create({
      data: {
        role: "LEADER",
        loginId,
        pinHash: await hashPin(temporary),
        mustChangePin: true,
        phone,
        phoneMasked: `${phone.slice(0, 2)}••••••${phone.slice(-2)}`,
        member: {
          create: {
            shgId,
            memberNo,
            name,
            phone,
            phoneMasked: `${phone.slice(0, 2)}••••••${phone.slice(-2)}`,
            pieceRateDesc: "Order labour per unit",
          },
        },
      },
    });
    const call = await exotel().placeCall({ to: phone, flow: "RESET_PIN", refId: user_.id, vars: { tempPin: temporary, digits: "6" } });
    await db.pinReset.create({
      data: { userId: user_.id, requestedById: user.id, callRef: call.callId, status: "CALLED", completedAt: new Date() },
    });
    await db.shg.update({ where: { id: shgId }, data: { activeMembers: { increment: 1 } } });
    await audit(user, "LEADER_ONBOARDED", "user", user_.id, { loginId });
    target = flashUrl("/ops/onboarding", { ok: "leaderCreated" });
  } catch (error) {
    target = flashUrl("/ops/onboarding", { err: errorCode(error) });
  }
  redirect(target);
}

export async function ruleDisputeAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  const disputeId = String(formData.get("disputeId") ?? "");
  const resolution = String(formData.get("resolution") ?? "");
  let target: string;
  try {
    await requestOpsRuling(disputeId, resolution, user);
    target = flashUrl("/ops/disputes", { ok: "rulingPending" });
  } catch (error) {
    target = flashUrl("/ops/disputes", { err: errorCode(error) });
  }
  redirect(target);
}

export async function reconcileAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  let target: string;
  try {
    const providerRef = String(formData.get("providerRef") ?? "");
    const payoutId = String(formData.get("payoutId") ?? "");
    const status = formData.get("status") === "FAILED" ? "FAILED" : "PAID";
    if (!payoutId) throw new Error("NOT_FOUND");
    await confirmPayout(payoutId, providerRef || null, status, user);
    target = flashUrl("/ops/payments", { ok: "reconciled" });
  } catch (error) {
    target = flashUrl("/ops/payments", { err: errorCode(error) });
  }
  redirect(target);
}

export async function saveVoiceScriptAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  let target: string;
  try {
    const key = String(formData.get("key") ?? "");
    const locale = String(formData.get("locale") ?? "");
    const text = String(formData.get("text") ?? "").trim();
    if (!key || !locale || !text) throw new Error("TITLE_REQUIRED");
    await db.voiceScript.upsert({
      where: { key_locale: { key, locale } },
      update: { text },
      create: { key, locale, text },
    });
    await audit(user, "VOICE_SCRIPT_SAVED", "voice_script", `${key}:${locale}`);
    target = flashUrl("/ops/voice", { ok: "scriptSaved" });
  } catch (error) {
    target = flashUrl("/ops/voice", { err: errorCode(error) });
  }
  redirect(target);
}

export async function testIntegrationAction(formData: FormData): Promise<void> {
  const user = await requireRole("OPS");
  const provider = String(formData.get("provider") ?? "");
  let target: string;
  try {
    if (provider === "exotel") {
      await exotel().placeCall({ to: "9000000000", flow: "CONFIRM_TASK", refId: "console-test", vars: {} });
    } else if (provider === "twilio") {
      // A console test must not send a real SMS; it only proves configuration.
      if (!hasTwilioSms())
        throw new Error("BLOCKED:add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and a sender number or Messaging Service");
    } else if (provider === "sarvam") {
      await speech().synthesize({ text: "SakhiSetu test", locale: "kn" });
    } else if (provider === "razorpay") {
      await payments().createPayment({ amountPaise: 100, receipt: `test-${Date.now()}`, notes: { test: "1" } });
    } else if (provider === "companion") {
      const model = companionModel();
      if (!model.available) throw new Error("BLOCKED:add SARVAM_API_KEY or GEMINI_API_KEY and set NEXT_PUBLIC_COMPANION_LLM=on");
      await model.ask({ question: "Say OK.", locale: "en", facts: "No order facts." });
    } else if (provider === "razorpayx") {
      await payouts().createPayout({
        amountPaise: 100,
        accountNumber: "123456789012",
        ifsc: "HDFC0001234",
        idempotencyKey: `console-${Date.now()}`,
        referenceId: "console-test",
        narration: "SakhiSetu test",
      });
    } else {
      throw new Error("NOT_FOUND");
    }
    await audit(user, "INTEGRATION_TEST", "integration", provider);
    target = flashUrl("/ops/integrations", { ok: "integrationOk" });
  } catch (error) {
    target = flashUrl("/ops/integrations", { err: errorCode(error) });
  }
  redirect(target);
}
