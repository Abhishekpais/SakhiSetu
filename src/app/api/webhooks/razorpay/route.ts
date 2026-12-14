import { payments } from "@/integrations/razorpay";
import { db } from "@/lib/db";
import { markPaymentPaid } from "@/lib/services/money";

export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();
  const signature = request.headers.get("x-razorpay-signature");
  if (!payments().verifyWebhook(raw, signature)) {
    return new Response("invalid signature", { status: 403 });
  }

  let body: { event?: string; payload?: { payment?: { entity?: { id?: string; order_id?: string; status?: string } } } };
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const entity = body.payload?.payment?.entity;
  const event = body.event ?? "unknown";
  const externalId = `${entity?.id ?? "unknown"}:${event}`;

  try {
    await db.webhookEvent.create({ data: { provider: "razorpay", externalId, kind: "payment" } });
  } catch {
    return Response.json({ ok: true, duplicate: true });
  }

  if (entity?.order_id && (event === "payment.captured" || entity.status === "captured")) {
    const payment = await db.payment.findFirst({ where: { providerRef: entity.order_id } });
    if (payment) {
      await markPaymentPaid(payment.id, null, entity.id ?? payment.providerRef ?? undefined);
    }
  }

  return Response.json({ ok: true });
}
