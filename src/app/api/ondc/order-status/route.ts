import { z } from "zod";
import { simulateBecknLatency } from "@/lib/esaras/beckn";
import { updateOndcOrderStatus } from "@/lib/esaras/store";

const StatusSchema = z.object({
  ondc_order_id: z.string().trim().min(1),
  status: z.enum(["PENDING", "ACCEPTED", "PACKED", "READY_FOR_DISPATCH"]),
});

/**
 * POST /api/ondc/order-status
 * Updates an incoming ONDC order's fulfillment status from the Leader Portal.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = StatusSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Invalid status payload" }, { status: 400 });
  }

  try {
    const order = await updateOndcOrderStatus(parsed.data.ondc_order_id, parsed.data.status);
    return Response.json({ ok: true, order });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Order not found";
    return Response.json({ ok: false, error: message }, { status: 404 });
  }
}
