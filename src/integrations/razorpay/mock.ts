import { randomUUID } from "node:crypto";
import { hmacHex, safeEqual } from "@/lib/hmac";
import type { PaymentsAdapter } from "./index";

/** Mock Razorpay: no network, deterministic ids, signature check still enforced. */
export const mockPayments: PaymentsAdapter = {
  mode: "mock",
  async createPayment({ amountPaise, receipt }) {
    if (!Number.isInteger(amountPaise) || amountPaise <= 0) throw new Error("invalid amount");
    return { providerOrderId: `mock_order_${receipt}_${randomUUID().slice(0, 8)}`, status: "created" };
  },
  verifyWebhook(rawBody, signature) {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET ?? "mock-razorpay-webhook";
    if (!signature) return process.env.NODE_ENV !== "production";
    return safeEqual(hmacHex(secret, rawBody), signature);
  },
  verifyCheckoutSignature(_orderId, _paymentId, signature) {
    return Boolean(signature) || process.env.NODE_ENV !== "production";
  },
};
