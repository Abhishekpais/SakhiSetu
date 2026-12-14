import { z } from "zod";
import {
  calculateOndcQuote,
  createBecknContext,
  simulateBecknLatency,
} from "@/lib/esaras/beckn";
import { getEsarasItem } from "@/lib/esaras/store";

const InitSchema = z.object({
  ondc_item_id: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  buyerOrg: z.string().trim().default("Ananya Traders"),
  deliveryCity: z.string().trim().default("Bengaluru, Karnataka"),
  transaction_id: z.string().trim().optional(),
});

/**
 * POST /api/ondc/init
 * Returns a Beckn `on_init` draft order quote with fulfillment & payment terms.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = InitSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Invalid init input" }, { status: 400 });
  }

  const item = await getEsarasItem(parsed.data.ondc_item_id);
  if (!item) {
    return Response.json({ ok: false, error: "Item not found" }, { status: 404 });
  }

  const quote = calculateOndcQuote(item, parsed.data.quantity);
  const context = createBecknContext("on_init", parsed.data.transaction_id);

  return Response.json({
    ok: true,
    transaction_id: context.transaction_id,
    quote,
    on_init: {
      context,
      message: {
        order: {
          provider: { id: item.provider_id, descriptor: { name: item.shg_name } },
          items: [{ id: item.ondc_item_id, quantity: { count: parsed.data.quantity } }],
          billing: { name: parsed.data.buyerOrg },
          fulfillments: [
            {
              id: "F1",
              type: "Delivery",
              end: { location: { address: { city: parsed.data.deliveryCity, country: "IND" } } },
            },
          ],
          payment: {
            type: "ON-ORDER",
            collected_by: "BAP",
            status: "NOT-PAID",
          },
          quote: {
            price: { currency: "INR", value: quote.total.toFixed(2) },
            breakup: quote.breakup,
          },
        },
      },
    },
  });
}
