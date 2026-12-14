import { upsertIvrStatus } from "@/lib/ivr/status";

export type SelfHostedIvrResult = {
  status: number;
  mode: "livekit-sip" | "mock";
  data: unknown;
};

/**
 * Initiates an outbound IVR call via the self-hosted FastAPI + LiveKit + FreeSWITCH
 * stack (`ivr-telephony/api/webhook_server.py`). Never calls FreJun Teler.
 */
export async function initiateSelfHostedIvrCall(input: {
  phone: string;
  promptText?: string;
  orderId?: string;
  locale?: "en" | "hi" | "kn";
}): Promise<SelfHostedIvrResult> {
  const endpoint = process.env.SELF_HOSTED_IVR_URL?.trim() || "http://127.0.0.1:8000/api/call/outbound";
  const cleanPhone = input.phone.trim();
  const context = [
    input.orderId ? `Order ID: ${input.orderId}` : "",
    input.locale ? `Language: ${input.locale}` : "",
    (input.promptText ?? "").trim() || "Press 1 to vote YES. Press 2 to vote NO.",
  ]
    .filter(Boolean)
    .join(" | ");

  const callId = `lk-${Date.now()}`;
  upsertIvrStatus({
    id: callId,
    phone: cleanPhone,
    locale: input.locale ?? "en",
    orderId: input.orderId,
    stage: "Queued",
  });

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        to: cleanPhone,
        context,
        order_id: input.orderId ?? "",
        caller_id: "1001",
      }),
      signal: AbortSignal.timeout(5000),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      upsertIvrStatus({
        id: callId,
        phone: cleanPhone,
        locale: input.locale ?? "en",
        orderId: input.orderId,
        stage: "Failed",
        reason: `HTTP ${res.status}`,
      });
      throw new Error(`self-hosted IVR failed: ${res.status}`);
    }

    upsertIvrStatus({
      id: callId,
      phone: cleanPhone,
      locale: input.locale ?? "en",
      orderId: input.orderId,
      stage: "Answered",
    });
    return { status: res.status, mode: "livekit-sip", data };
  } catch (error) {
    // If the WSL2/Docker LiveKit+FreeSWITCH stack is not running locally, record a safe local mock call.
    const msg = error instanceof Error ? error.message : "unreachable";
    if (msg.startsWith("self-hosted IVR failed:")) {
      throw error;
    }
    upsertIvrStatus({
      id: callId,
      phone: cleanPhone,
      locale: input.locale ?? "en",
      orderId: input.orderId,
      stage: "Message played",
      reason: "Self-hosted LiveKit/FreeSWITCH offline (mock mode)",
    });
    return {
      status: 200,
      mode: "mock",
      data: {
        ok: true,
        mode: "mock",
        call_id: callId,
        to: cleanPhone,
        note: "Start ivr-telephony (Docker + webhook_server.py) for live SIP audio.",
      },
    };
  }
}
