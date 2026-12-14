import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { payments } from "@/integrations/razorpay";
import { startPayment } from "@/lib/services/money";

export async function POST(request: Request): Promise<Response> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER") {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { orderId?: string; kind?: string };
  try {
    body = (await request.json()) as { orderId?: string; kind?: string };
  } catch {
    return Response.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const orderId = String(body.orderId ?? "").trim();
  const kind = body.kind === "BALANCE" ? "BALANCE" : "ADVANCE";
  if (!orderId) {
    return Response.json({ ok: false, error: "ORDER_ID_REQUIRED" }, { status: 400 });
  }

  const order = await db.order.findUnique({ where: { id: orderId }, select: { id: true, code: true, buyerId: true, title: true } });
  if (!order || (user.buyerId && order.buyerId !== user.buyerId)) {
    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
  }

  try {
    const payment = await startPayment(orderId, kind, user);
    return Response.json({
      ok: true,
      paymentId: payment.id,
      razorpayOrderId: payment.providerRef,
      amountPaise: payment.amountPaise,
      currency: "INR",
      keyId: process.env.RAZORPAY_KEY_ID ?? "",
      mode: payments().mode,
      orderCode: order.code,
      orderTitle: order.title,
      buyerName: user.displayName,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "PAYMENT_INIT_FAILED";
    return Response.json({ ok: false, error: message }, { status: 400 });
  }
}
