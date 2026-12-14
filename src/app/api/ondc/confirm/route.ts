import { z } from "zod";
import { simulateBecknLatency } from "@/lib/esaras/beckn";
import { createOndcOrder } from "@/lib/esaras/store";

const ConfirmSchema = z.object({
  ondc_item_id: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  buyerOrg: z.string().trim().default("Ananya Traders"),
  deliveryCity: z.string().trim().default("Bengaluru, Karnataka"),
});

/**
 * POST /api/ondc/confirm
 * Generates an `ONDC-ESARAS-2026-XXXX` order ID, deducts catalog inventory,
 * and pushes the order into the Leader Portal's incoming ONDC orders feed.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = ConfirmSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Invalid confirm input" }, { status: 400 });
  }

  try {
    const order = await createOndcOrder({
      ondc_item_id: parsed.data.ondc_item_id,
      quantity: parsed.data.quantity,
      buyer_org: parsed.data.buyerOrg,
      delivery_city: parsed.data.deliveryCity,
    });
    return Response.json({
      ok: true,
      order,
      on_confirm: order.beckn_confirm_payload,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to confirm ONDC order";
    return Response.json({ ok: false, error: message }, { status: 422 });
  }
}
