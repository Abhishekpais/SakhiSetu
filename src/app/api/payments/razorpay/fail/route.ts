import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/session";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

export async function POST(request: Request): Promise<Response> {
  const user = await getSessionUser();
  if (!user || user.role !== "BUYER") {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: { paymentId?: string; status?: string; reason?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return Response.json({ ok: false, error: "INVALID_JSON" }, { status: 400 });
  }

  const paymentId = String(body.paymentId ?? "").trim();
  const nextStatus = body.status === "CANCELLED" ? "CANCELLED" : "FAILED";
  const reason = String(body.reason ?? "").trim().slice(0, 300);
  if (!paymentId) {
    return Response.json({ ok: false, error: "PAYMENT_ID_REQUIRED" }, { status: 400 });
  }

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    include: { order: { select: { id: true, buyerId: true } } },
  });
  if (!payment || (user.buyerId && payment.order.buyerId !== user.buyerId)) {
    return Response.json({ ok: false, error: "NOT_FOUND" }, { status: 404 });
  }
  if (payment.status === "PAID") {
    return Response.json({ ok: false, error: "ALREADY_PAID" }, { status: 409 });
  }

  await db.payment.update({ where: { id: payment.id }, data: { status: nextStatus } });
  await audit(user, `PAYMENT_${nextStatus}`, "order", payment.order.id, { paymentId: payment.id, reason });
  try {
    revalidatePath(`/buyer/orders/${payment.order.id}`);
    revalidatePath("/buyer/orders");
  } catch {
    // ignore outside Next.js request context
  }

  return Response.json({ ok: true, paymentId: payment.id, status: nextStatus });
}
