import { z } from "zod";
import {
  buildOnSearchPayload,
  simulateBecknLatency,
  type EsarasCatalogItem,
} from "@/lib/esaras/beckn";
import { publishBatchToEsaras } from "@/lib/esaras/store";

const PublishSchema = z.object({
  batchCode: z.string().trim().min(1),
  title: z.string().trim().min(2),
  category: z.enum(["Garments/Handloom", "Handicrafts", "Food/Spices"]).default("Garments/Handloom"),
  unitPrice: z.number().positive(),
  moq: z.number().int().positive().default(10),
  availableQty: z.number().int().positive(),
  shgName: z.string().trim().min(1).default("Shakti Mahila Sangha"),
  providerId: z.string().trim().min(1).default("SHG-KA-HAS-01"),
  district: z.string().trim().min(1).default("Hassan"),
  state: z.string().trim().min(1).default("Karnataka"),
  qualityPassed: z.boolean().default(true),
  packagingVerified: z.boolean().default(true),
});

/**
 * POST /api/esaras/publish-batch
 * Validates a quality-checked SHG batch, transforms it into an ONDC v1.2
 * `on_search` catalog item, and publishes it to the local eSaras catalog.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = PublishSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid batch payload" },
      { status: 400 },
    );
  }

  const data = parsed.data;
  if (!data.qualityPassed || !data.packagingVerified) {
    return Response.json(
      {
        ok: false,
        error: "Batch must pass 10-point quality gate and packaging verification before publishing to eSaras.",
      },
      { status: 422 },
    );
  }

  const slug = data.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  const itemId = `ESARAS-${data.batchCode.replace(/[^A-Za-z0-9-]/g, "").toUpperCase()}`;

  const item: EsarasCatalogItem = {
    ondc_item_id: itemId,
    provider_id: data.providerId,
    shg_name: data.shgName,
    district: data.district,
    state: data.state,
    title: data.title,
    category: data.category,
    unit_price: data.unitPrice,
    moq: data.moq,
    available_qty: data.availableQty,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: `https://esaras.in/product/${slug || itemId.toLowerCase()}`,
    published_at: new Date().toISOString(),
  };

  const saved = await publishBatchToEsaras(item);
  const becknPayload = buildOnSearchPayload([saved]);

  return Response.json({
    ok: true,
    ack: { message: { ack: { status: "ACK" } } },
    item: saved,
    becknPayload,
  });
}
