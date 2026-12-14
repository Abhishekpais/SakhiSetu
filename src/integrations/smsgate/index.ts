import { toE164 } from "@/lib/phone";

export type SmsAdapter = {
  mode: "live" | "mock";
  sendSms(input: { to: string; body: string }): Promise<{ messageId: string }>;
};

const SEND_TIMEOUT_MS = 10_000;

const config = () => ({
  url: (process.env.SMS_GATEWAY_URL ?? "").trim(),
  user: (process.env.SMS_GATEWAY_USER ?? "").trim(),
  pass: process.env.SMS_GATEWAY_PASS ?? "",
  templateId: (process.env.SMS_TEMPLATE_ID ?? "").trim(),
});

/** True when the local Android SMSGate server credentials are configured. */
export const hasSmsGate = (): boolean => {
  const c = config();
  return Boolean(c.url && c.user && c.pass);
};

export type SmsGateResponse = {
  status: number;
  data: unknown;
};

/**
 * Sends a single SMS through the local Android SMSGate HTTP API using
 * HTTP Basic Auth and `{ textMessage: { text }, phoneNumbers: [phone] }`.
 */
export async function sendViaSmsGate(input: {
  phone: string;
  message: string;
  simNumber?: number;
  templateId?: string;
}): Promise<SmsGateResponse> {
  const c = config();
  if (!c.url || !c.user || !c.pass) {
    throw new Error("SMS_GATEWAY_NOT_CONFIGURED");
  }

  const phone = toE164(input.phone);
  const auth = Buffer.from(`${c.user}:${c.pass}`).toString("base64");
  const payload: {
    textMessage: { text: string };
    phoneNumbers: string[];
    simNumber?: number;
    templateId?: string;
  } = {
    textMessage: { text: input.message },
    phoneNumbers: [phone],
  };
  if (input.simNumber !== undefined) {
    payload.simNumber = input.simNumber;
  }
  const templateId = (input.templateId ?? c.templateId).trim();
  if (templateId) {
    payload.templateId = templateId;
  }

  const res = await fetch(c.url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });

  const rawText = await res.text();
  let data: unknown = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }
  }

  if (!res.ok) {
    const detail = rawText.slice(0, 300);
    throw new Error(`smsgate failed: ${res.status}${detail ? ` ${detail}` : ""}`);
  }

  return { status: res.status, data };
}

/** SmsAdapter wrapper so existing leader messaging services can use SMSGate. */
export function smsGateSms(): SmsAdapter {
  if (!hasSmsGate()) {
    return {
      mode: "mock",
      async sendSms() {
        return { messageId: `mock-sms-${Date.now()}` };
      },
    };
  }
  return {
    mode: "live",
    async sendSms(input) {
      const result = await sendViaSmsGate({ phone: input.to, message: input.body });
      const payload = result.data as { id?: string; messageId?: string } | null;
      return { messageId: payload?.id ?? payload?.messageId ?? "smsgate" };
    },
  };
}
