import { buildOnSearchPayload, simulateBecknLatency } from "@/lib/esaras/beckn";
import { listEsarasCatalog } from "@/lib/esaras/store";

/**
 * POST /api/ondc/search
 * Filters the eSaras catalog and returns an ONDC v1.2 `on_search` JSON payload.
 */
export async function POST(request: Request): Promise<Response> {
  await simulateBecknLatency();

  let body: { query?: string; category?: string; state?: string; verifiedOnly?: boolean } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const items = await listEsarasCatalog({
    query: body.query,
    category: body.category,
    state: body.state,
    verifiedOnly: body.verifiedOnly,
  });

  return Response.json({
    ok: true,
    items,
    on_search: buildOnSearchPayload(items),
  });
}
