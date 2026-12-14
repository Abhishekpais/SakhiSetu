import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseJsonBody, requireApiUser } from "@/lib/api-auth";
import { errorCode } from "@/lib/flash";
import { listOrderMessages, sendOrderMessage } from "@/lib/services/order-messages";

const MessageSchema = z.object({
  body: z.string().trim().min(1, "Message is required").max(500, "Message must be 500 characters or fewer"),
});

/** GET /api/orders/[id]/messages — returns Buyer ↔ Leader messages for an order. */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser(["BUYER", "LEADER"]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  try {
    const messages = await listOrderMessages(id, auth.user);
    return Response.json({ ok: true, messages });
  } catch (error) {
    const code = errorCode(error);
    return Response.json({ ok: false, error: code }, { status: code === "NOT_FOUND" ? 404 : 403 });
  }
}

/** POST /api/orders/[id]/messages — sends a Buyer ↔ Leader message on an order. */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const auth = await requireApiUser(["BUYER", "LEADER"]);
  if (auth.error) return auth.error;

  const bodyResult = await parseJsonBody(request);
  if (bodyResult.error) return bodyResult.error;

  const parsed = MessageSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid message" },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  try {
    const message = await sendOrderMessage({
      orderId: id,
      body: parsed.data.body,
      actor: auth.user,
    });
    revalidatePath(`/buyer/orders/${id}`);
    revalidatePath(`/leader/orders/${id}`);
    return Response.json({ ok: true, message });
  } catch (error) {
    const code = errorCode(error);
    return Response.json({ ok: false, error: code }, { status: code === "NOT_FOUND" ? 404 : 422 });
  }
}
