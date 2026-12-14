import { hmacHex, safeEqual } from "@/lib/hmac";
import type { PlaceCallInput, VoiceAdapter } from "./index";

/** Deterministic in-memory Exotel mock. Records calls without any secret. */
export type MockCall = { callId: string; to: string; flow: string; refId: string; at: string };

const calls: MockCall[] = [];
let callSeq = 0;

export function mockCalls(): MockCall[] {
  return [...calls].reverse();
}

export function resetMockOutbox(): void {
  calls.length = 0;
  callSeq = 0;
}

export const mockExotel: VoiceAdapter = {
  mode: "mock",
  async placeCall(input: PlaceCallInput) {
    callSeq += 1;
    const callId = `mock-call-${String(callSeq).padStart(4, "0")}`;
    calls.push({ callId, to: input.to, flow: input.flow, refId: input.refId, at: new Date().toISOString() });
    return { callId, status: "queued" };
  },
  verifyWebhook(rawBody, signature) {
    const secret = process.env.EXOTEL_API_TOKEN ?? "mock-exotel-secret";
    if (!signature) return process.env.NODE_ENV !== "production";
    return safeEqual(hmacHex(secret, rawBody), signature);
  },
};
