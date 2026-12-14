import { db } from "@/lib/db";
import { mapGatewayEventToStage, upsertIvrStatus } from "@/lib/ivr/status";

type FrejunWebhookPayload = {
  type?: string;
  event?: string;
  status?: string;
  call_id?: string;
  callId?: string;
  dtmf?: string | number;
  digit?: string | number;
  digits?: string | number;
  from_number?: string;
  to_number?: string;
  error?: string;
  reason?: string;
  data?: {
    call_id?: string;
    from?: string;
    to?: string;
    dtmf?: string | number;
    digit?: string | number;
    digits?: string | number;
    status?: string;
    reason?: string;
  };
  payload?: {
    dtmf?: string | number;
    digit?: string | number;
    digits?: string | number;
    status?: string;
    call_id?: string;
    reason?: string;
  };
};

function extractDigit(body: FrejunWebhookPayload): string | null {
  const raw =
    body.dtmf ??
    body.digit ??
    body.digits ??
    body.data?.dtmf ??
    body.data?.digit ??
    body.data?.digits ??
    body.payload?.dtmf ??
    body.payload?.digit ??
    body.payload?.digits;
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  return text.length > 0 ? text : null;
}

/**
 * POST /api/ivr/webhook
 * Receives FreJun call status and DTMF keypad press events, logs/saves them,
 * updates per-recipient call status, and returns HTTP 200 OK within 5 seconds.
 */
export async function POST(request: Request): Promise<Response> {
  let body: FrejunWebhookPayload = {};
  try {
    body = (await request.json()) as FrejunWebhookPayload;
  } catch {
    const text = await request.text().catch(() => "");
    console.log("[IVR WEBHOOK] non-JSON payload:", text);
    return Response.json({ ok: true }, { status: 200 });
  }

  const callId = body.call_id ?? body.callId ?? body.data?.call_id ?? body.payload?.call_id ?? null;
  const event = body.type ?? body.event ?? body.status ?? body.data?.status ?? body.payload?.status ?? "unknown";
  const from = body.from_number ?? body.data?.from ?? null;
  const to = body.to_number ?? body.data?.to ?? null;
  const digit = extractDigit(body);
  const reason = body.reason ?? body.error ?? body.data?.reason ?? body.payload?.reason;
  const stage = mapGatewayEventToStage(event, digit);

  if (callId || to) {
    upsertIvrStatus({
      id: callId ?? `wh-${to ?? Date.now()}`,
      phone: to ?? from ?? "unknown",
      stage,
      digit: digit ?? undefined,
      reason: stage === "Failed" ? (reason ?? event) : undefined,
    });
  }

  console.log("[IVR WEBHOOK]", {
    event,
    stage,
    callId,
    digit,
    from,
    to,
    body,
  });

  // Persist best-effort to AuditLog with a 2s guard so we always respond < 5s.
  try {
    await Promise.race([
      db.auditLog.create({
        data: {
          actorRole: "SYSTEM",
          action: digit ? "IVR_DTMF_PRESSED" : "IVR_CALL_STATUS",
          target: "ivr_call",
          targetId: callId,
          meta: JSON.stringify({ event, stage, digit, to, reason }),
        },
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("DB_TIMEOUT")), 2000)),
    ]);
  } catch (error) {
    console.warn("[IVR WEBHOOK] auditLog write skipped:", error instanceof Error ? error.message : error);
  }

  return Response.json({ ok: true, event, stage, callId, digit }, { status: 200 });
}
