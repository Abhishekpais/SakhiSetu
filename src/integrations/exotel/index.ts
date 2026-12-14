import { hmacHex, safeEqual } from "@/lib/hmac";
import { mockExotel } from "./mock";

/**
 * Exotel Voice adapter.
 * Sandbox only. Keypad (DTMF) entry happens on the call: a PIN is never sent in
 * a request body, never appears in our logs, and reset calls are placed by the
 * system so the person who triggered the reset never hears or sees the PIN.
 *
 * SMS is handled by the Twilio adapter (src/integrations/twilio).
 */
export type ExotelFlow = "KEYPAD_LOGIN" | "CONFIRM_TASK" | "RESET_PIN" | "VOTE";

export type PlaceCallInput = {
  to: string;
  flow: ExotelFlow;
  refId: string;
  /** Templated variables only. Never a PIN, never a card or bank secret. */
  vars?: Record<string, string>;
};

export type VoiceAdapter = {
  readonly mode: "mock" | "sandbox";
  placeCall(input: PlaceCallInput): Promise<{ callId: string; status: string }>;
  verifyWebhook(rawBody: string, signature: string | null): boolean;
};

export function verifyHmac(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  return safeEqual(hmacHex(secret, rawBody), signature);
}

const config = () => ({
  sid: process.env.EXOTEL_ACCOUNT_SID ?? "",
  key: process.env.EXOTEL_API_KEY ?? "",
  token: process.env.EXOTEL_API_TOKEN ?? "",
  baseUrl: process.env.EXOTEL_BASE_URL ?? "https://api.exotel.com",
  exophone: process.env.EXOTEL_EXOPHONE ?? "",
  appOrigin: process.env.APP_ORIGIN ?? "",
});

/** Voice needs credentials and an ExoPhone; SMS has moved to Twilio. */
export const hasExotel = () => {
  const c = config();
  return Boolean(c.sid && c.key && c.token && c.exophone);
};

export function exotel(): VoiceAdapter {
  if (!hasExotel()) return mockExotel;
  const c = config();
  const auth = Buffer.from(`${c.key}:${c.token}`).toString("base64");

  return {
    mode: "sandbox",
    async placeCall(input) {
      const body = new URLSearchParams({
        From: c.exophone,
        To: input.to,
        CallerId: c.exophone,
        StatusCallback: `${c.appOrigin}/api/webhooks/exotel`,
        CustomField: `${input.flow}:${input.refId}`,
        TimeLimit: "240",
      });
      const res = await fetch(`${c.baseUrl}/v1/Accounts/${c.sid}/Calls/connect.json`, {
        method: "POST",
        headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!res.ok) throw new Error(`exotel call failed: ${res.status}`);
      const json = (await res.json()) as { Call?: { Sid?: string; Status?: string } };
      return { callId: json.Call?.Sid ?? "unknown", status: json.Call?.Status ?? "queued" };
    },
    verifyWebhook(rawBody, signature) {
      return verifyHmac(rawBody, signature, c.token);
    },
  };
}
