import { payouts } from "@/integrations/razorpayx";
import { db } from "@/lib/db";
import { confirmPayout } from "@/lib/services/money";

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  if (!payouts().verifyWebhook(raw, signature)) {
    return new Response("invalid signature", { status: 403 });
  }

  let body: { event?: string; payload?: { payout?: { entity?: { id?: string; utr?: string; status?: string } } } };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const entity = body.payload?.payout?.entity;
  const event = body.event ?? "unknown";
  const externalId = `${entity?.id ?? "unknown"}:${event}`;

  try {
    await db.webhookEvent.create({ data: { provider: "razorpayx", externalId, kind: "payout" } });
  } catch {
    return Response.json({ ok: true, duplicate: true });
  }

  if (entity?.id) {
    const payout = await db.payout.findFirst({ where: { providerRef: entity.id } });
    if (payout) {
      const status = entity.status === "failed" || entity.status === "reversed" ? "FAILED" : "PAID";
      await confirmPayout(payout.id, entity.utr ?? entity.id, status, null);
    }
  }

  return Response.json({ ok: true });
}
