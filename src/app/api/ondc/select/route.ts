import { z } from "zod";
import {
  calculateOndcQuote,
  createBecknContext,
  simulateBecknLatency,
} from "@/lib/esaras/beckn";
import { getEsarasItem } from "@/lib/esaras/store";

const SelectSchema = z.object({
  ondc_item_id: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  transaction_id: z.string().trim().optional(),
});

/**
 * POST /api/ondc/select
 * Computes an ONDC `on_select` quote breakup for the requested item & quantity.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = SelectSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ ok: false, error: "Invalid select input" }, { status: 400 });
  }

  const item = await getEsarasItem(parsed.data.ondc_item_id);
  if (!item) {
    return Response.json({ ok: false, error: "Item not found in eSaras catalog" }, { status: 404 });
  }
  if (parsed.data.quantity < item.moq) {
    return Response.json(
      { ok: false, error: `Minimum order quantity (MOQ) is ${item.moq} units.` },
      { status: 422 },
    );
  }
  if (parsed.data.quantity > item.available_qty) {
    return Response.json(
      { ok: false, error: `Only ${item.available_qty} units currently available.` },
      { status: 422 },
    );
  }

  const quote = calculateOndcQuote(item, parsed.data.quantity);
  const context = createBecknContext("on_select", parsed.data.transaction_id);

  return Response.json({
    ok: true,
    transaction_id: context.transaction_id,
    quote,
    on_select: {
      context,
      message: {
        order: {
          provider: { id: item.provider_id },
          items: [{ id: item.ondc_item_id, quantity: { count: parsed.data.quantity } }],
          quote: {
            price: { currency: "INR", value: quote.total.toFixed(2) },
            breakup: quote.breakup,
          },
        },
      },
    },
  });
}
