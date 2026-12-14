import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { payments } from "@/integrations/razorpay";
import { markPaymentPaid } from "@/lib/services/money";

export async function POST(request: Request): Promise<Response> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER") {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: {
    paymentId?: string;
    razorpay_order_id?: string;
    razorpay_payment_id?: string;
    razorpay_signature?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const paymentId = String(body.paymentId ?? "").trim();
  const rpOrderId = String(body.razorpay_order_id ?? "").trim();
  const rpPaymentId = String(body.razorpay_payment_id ?? "").trim();
  const rpSignature = String(body.razorpay_signature ?? "").trim();

  if (!paymentId || !rpOrderId || !rpPaymentId || !rpSignature) {
    return Response.json({ ok: false, error: "MISSING_SIGNATURE_FIELDS" }, { status: 400 });
  }

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { buyerId: true } } },
  });
  if (!payment || (user.buyerId && payment.order.buyerId !== user.buyerId)) {
    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
  }
  if (payment.status === "PAID") {
    return Response.json({ ok: true, duplicate: true, paymentId: payment.id });
  }
  if (payment.providerRef && payment.providerRef !== rpOrderId) {
    return Response.json({ ok: false, error: "ORDER_ID_MISMATCH" }, { status: 400 });
  }

  const valid = payments().verifyCheckoutSignature(rpOrderId, rpPaymentId, rpSignature);
  if (!valid) {
    await db.payment.update({ where: { id: payment.id }, data: { status: "FAILED" } });
    return Response.json({ ok: false, error: "INVALID_SIGNATURE" }, { status: 403 });
  }

  const updated = await markPaymentPaid(payment.id, user, rpPaymentId);
  try {
    revalidatePath(`/buyer/orders/${payment.orderId}`);
    revalidatePath("/buyer/orders");
    revalidatePath("/buyer");
    revalidatePath(`/leader/orders/${payment.orderId}`);
    revalidatePath("/leader/payouts");
    revalidatePath("/member/pay");
    revalidatePath("/ops/payments");
  } catch {
    // ignore outside Next.js request context
  }
  return Response.json({ ok: true, paymentId: updated.id, status: "PAID", providerRef: rpPaymentId });
}
