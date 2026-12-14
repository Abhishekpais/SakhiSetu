import { toE164 } from "@/lib/phone";
import { mockSms } from "./mock";

/**
 * Twilio SMS adapter. The leader sends a plain message to members; Twilio owns
 * delivery and calls the status webhook. No credentials means the in-memory mock.
 *
 * Auth is the account auth token only. Twilio also signs delivery callbacks with
 * that token, so an API-key-only setup would send messages but reject every
 * callback; one credential avoids that failure mode.
 */
export type SmsInput = { to: string; body: string };
export type SmsResult = { messageId: string };

export type SmsAdapter = {
  readonly mode: "mock" | "live";
  sendSms(input: SmsInput): Promise<SmsResult>;
};

/** A stuck provider call must not hold the leader's submit open. */
const SEND_TIMEOUT_MS = 10_000;

const config = () => ({
  sid: process.env.TWILIO_ACCOUNT_SID ?? "",
  token: process.env.TWILIO_AUTH_TOKEN ?? "",
  from: process.env.TWILIO_FROM_NUMBER ?? "",
  service: process.env.TWILIO_MESSAGING_SERVICE_SID ?? "",
  appOrigin: process.env.APP_ORIGIN ?? "",
});

/** Credentials plus a sender: without a sender Twilio rejects every message. */
export const hasTwilioSms = () => {
  const c = config();
  return Boolean(c.sid && c.token && (c.from || c.service));
};

export function twilioSms(): SmsAdapter {
  if (!hasTwilioSms()) return mockSms;
  const c = config();
  const auth = Buffer.from(`${c.sid}:${c.token}`).toString("base64");
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${c.sid}/Messages.json`;

  return {
    mode: "live",
    async sendSms(input) {
      const body = new URLSearchParams({ To: toE164(input.to), Body: input.body });
      if (c.service) body.set("MessagingServiceSid", c.service);
      else body.set("From", c.from);
      if (c.appOrigin) body.set("StatusCallback", `${c.appOrigin}/api/webhooks/twilio/sms`);

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!res.ok) {
        // The provider body names the failing recipient; the caller counts the
        // failure and never shows this text to the leader.
        const detail = (await res.text()).slice(0, 300);
        throw new Error(`twilio sms failed: ${res.status}${detail ? ` ${detail}` : ""}`);
      }
      const json = (await res.json()) as { sid?: string };
      return { messageId: json.sid ?? "unknown" };
    },
  };
}
