import { randomUUID } from "node:crypto";
import { hmacHex, safeEqual } from "@/lib/hmac";

/**
 * RazorpayX Payouts: money out to the SHG bank account.
 * Every call carries an idempotency key so a retry can never double-pay.
 */
export type PayoutsAdapter = {
  readonly mode: "mock" | "sandbox";
  validateAccount(input: { accountNumber: string; ifsc: string }): Promise<{ valid: boolean; name?: string }>;
  createPayout(input: {
    amountPaise: number;
    accountNumber: string;
    ifsc: string;
    idempotencyKey: string;
    referenceId: string;
    narration: string;
  }): Promise<{ providerRef: string; status: string }>;
  verifyWebhook(rawBody: string, signature: string | null): boolean;
};

const keyId = () => process.env.RAZORPAYX_KEY_ID ?? process.env.RAZORPAY_KEY_ID ?? "";
const keySecret = () => process.env.RAZORPAYX_KEY_SECRET ?? process.env.RAZORPAY_KEY_SECRET ?? "";
const webhookSecret = () => process.env.RAZORPAYX_WEBHOOK_SECRET ?? "";

export const hasRazorpayX = () => Boolean(keyId() && keySecret() && process.env.RAZORPAYX_ACCOUNT_NUMBER);

const authHeader = () => `Basic ${Buffer.from(`${keyId()}:${keySecret()}`).toString("base64")}`;

export function payouts(): PayoutsAdapter {
  if (!hasRazorpayX()) return mockPayouts;

  return {
    mode: "sandbox",
    async validateAccount({ accountNumber, ifsc }) {
      const res = await fetch("https://api.razorpay.com/v1/fund_accounts/validations", {
        method: "POST",
        headers: { Authorization: authHeader(), "Content-Type": "application/json" },
        body: JSON.stringify({
          account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
          fund_account: {
            account_type: "bank_account",
            bank_account: { name: "SHG", ifsc, account_number: accountNumber },
          },
        }),
      });
      if (!res.ok) return { valid: false };
      const json = (await res.json()) as { results?: { account_status?: string; registered_name?: string } };
      return { valid: json.results?.account_status === "active", name: json.results?.registered_name };
    },
    async createPayout({ amountPaise, accountNumber, ifsc, idempotencyKey, referenceId, narration }) {
      const res = await fetch("https://api.razorpay.com/v1/payouts", {
        method: "POST",
        headers: {
          Authorization: authHeader(),
          "Content-Type": "application/json",
          "X-Payout-Idempotency": idempotencyKey,
        },
        body: JSON.stringify({
          account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
          amount: amountPaise,
          currency: "INR",
          mode: "NEFT",
          purpose: "payout",
          reference_id: referenceId,
          narration,
          fund_account: {
            account_type: "bank_account",
            bank_account: { name: "SHG", ifsc, account_number: accountNumber },
          },
        }),
      });
      if (!res.ok) throw new Error(`razorpayx payout failed: ${res.status}`);
      const json = (await res.json()) as { id: string; status: string };
      return { providerRef: json.id, status: json.status };
    },
    verifyWebhook(rawBody, signature) {
      if (!signature) return false;
      return safeEqual(hmacHex(webhookSecret(), rawBody), signature);
    },
  };
}

export const mockPayouts: PayoutsAdapter = {
  mode: "mock",
  async validateAccount({ accountNumber, ifsc }) {
    return { valid: /^\d{9,18}$/.test(accountNumber) && /^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc), name: "SHAKTI MAHILA SANGHA" };
  },
  async createPayout({ amountPaise }) {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error("invalid payout amount");
    return { providerRef: `mock_pout_${randomUUID().slice(0, 10)}`, status: "processing" };
  },
  verifyWebhook(rawBody, signature) {
    const secret = process.env.RAZORPAYX_WEBHOOK_SECRET ?? "mock-razorpayx-webhook";
    if (!signature) return process.env.NODE_ENV !== "production";
    return safeEqual(hmacHex(secret, rawBody), signature);
  },
};
