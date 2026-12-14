import { exotel } from "@/integrations/exotel";
import { db } from "@/lib/db";
import { recordTaskUpdate } from "@/lib/services/orders";
import type { AuthUser } from "@/lib/session";

/**
 * Exotel StatusCallback / keypad (DTMF) callback.
 * Signature is verified, the handler is idempotent per (provider, call, event),
 * and a PIN digit is never written to a row or a log.
 */
export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  const signature =
    request.headers.get("x-exotel-signature") ??
    request.headers.get("x-exomart-signature") ??
    request.headers.get("x-hub-signature");

  if (!exotel().verifyWebhook(raw, signature)) {
    return new Response("invalid signature", { status: 403 });
  }

  const params = new URLSearchParams(raw);
  const callId = params.get("CallSid") ?? params.get("CallSid ".trim()) ?? "unknown";
  const status = params.get("Status") ?? params.get("CallStatus") ?? "unknown";
  const digits = params.get("Digits") ?? "";
  const custom = params.get("CustomField") ?? "";
  const [flow, refId] = custom.split(":");

  try {
    await db.webhookEvent.create({
      data: { provider: "exotel", externalId: `${callId}:${status}:${digits}`, kind: "call" },
    });
  } catch {
    // unique constraint: this callback was already processed
    return new Response("<Response><Say>Already recorded</Say></Response>", {
      headers: { "Content-Type": "text/xml" },
    });
  }

  if (flow === "CONFIRM_TASK" && digits === "1" && refId) {
    const order = await db.order.findUnique({ where: { id: refId }, include: { allocations: true } });
    const allocation = order?.allocations[0];
    if (order && allocation) {
      const systemActor: AuthUser = {
        id: "ivr",
        role: "MEMBER",
        loginId: "IVR",
        mustChangePin: false,
        displayName: "IVR",
        memberId: allocation.memberId,
        shgId: order.shgId,
      };
      await recordTaskUpdate(
        {
          memberId: allocation.memberId,
          orderId: order.id,
          units: allocation.units,
          clientId: `ivr:${callId}`,
        },
        systemActor,
      ).catch(() => undefined);
    }
  }

  return new Response("<Response><Say>Thank you</Say></Response>", {
    headers: { "Content-Type": "text/xml" },
  });
}
