import { hmacHex, safeEqual } from "@/lib/hmac";
import { mockPayments } from "./mock";

/**
 * Razorpay Payments: buyer advance and balance only.
 * Member payouts never go through Route (linked accounts need > ₹40 lakh
 * turnover); payouts to the SHG account are RazorpayX.
 */
export type PaymentsAdapter = {
  readonly mode: "mock" | "sandbox";
  createPayment(input: { amountPaise: number; receipt: string; notes: Record<string, string> }): Promise<{ providerOrderId: string; status: string }>;
  verifyWebhook(rawBody: string, signature: string | null): boolean;
  verifyCheckoutSignature(providerOrderId: string, paymentId: string, signature: string): boolean;
};

export { safeEqual };

const keyId = () => process.env.RAZORPAY_KEY_ID ?? "";
const keySecret = () => process.env.RAZORPAY_KEY_SECRET ?? "";
const webhookSecret = () => process.env.RAZORPAY_WEBHOOK_SECRET ?? "";
export const hasRazorpay = () => Boolean(keyId() && keySecret());

export function payments(): PaymentsAdapter {
  if (!hasRazorpay()) return mockPayments;

  return {
    mode: "sandbox",
    async createPayment({ amountPaise, receipt, notes }) {
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${keyId()}:${keySecret()}`).toString("base64")}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt, notes }),
      });
      if (!res.ok) throw new Error(`razorpay order failed: ${res.status}`);
      const json = (await res.json()) as { id: string; status: string };
      return { providerOrderId: json.id, status: json.status };
    },
    verifyWebhook(rawBody, signature) {
      if (!signature) return false;
      return safeEqual(hmacHex(webhookSecret(), rawBody), signature);
    },
    verifyCheckoutSignature(providerOrderId, paymentId, signature) {
      return safeEqual(hmacHex(keySecret(), `${providerOrderId}|${paymentId}`), signature);
    },
  };
}
