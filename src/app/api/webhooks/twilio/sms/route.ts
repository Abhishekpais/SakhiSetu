import { db } from "@/lib/db";
import { verifyTwilioSignature } from "@/integrations/twilio/signature";

/**
 * Twilio message status callback. Fails closed: without the account auth token
 * no callback can verify, and an unsigned or altered body is rejected.
 */
export async function POST(request: Request): Promise<Response> {
  const params = new URLSearchParams(await request.text());
  const token = process.env.TWILIO_AUTH_TOKEN ?? "";

  if (!verifyTwilioSignature(request.url, params, request.headers.get("x-twilio-signature"), token)) {
    return new Response("invalid signature", { status: 403 });
  }

  const sid = params.get("MessageSid");
  const status = params.get("MessageStatus");
  if (!sid || !status) return new Response(null, { status: 204 });

  try {
    await db.webhookEvent.create({
      data: { provider: "twilio", externalId: `${sid}:${status}`, kind: "sms", status },
    });
  } catch (error) {
    // Unique (provider, externalId, kind): this transition was already stored.
    // Anything else must surface so Twilio retries instead of losing the status.
    if ((error as { code?: string }).code !== "P2002") throw error;
  }
  return new Response(null, { status: 204 });
}
