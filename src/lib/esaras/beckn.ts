export type EsarasCatalogItem = {
  ondc_item_id: string;
  provider_id: string;
  shg_name: string;
  district: string;
  state: string;
  title: string;
  category: "Garments/Handloom" | "Handicrafts" | "Food/Spices";
  unit_price: number; // INR
  moq: number;
  available_qty: number;
  images: string[];
  is_esaras_verified: boolean;
  esaras_deep_link: string;
  published_at: string;
  beckn_log?: unknown;
};

export type OndcOrderStatus = "PENDING" | "ACCEPTED" | "PACKED" | "READY_FOR_DISPATCH";

export type OndcQuoteBreakupItem = {
  title: string;
  price: { currency: "INR"; value: string };
};

export type OndcOrder = {
  ondc_order_id: string;
  ondc_item_id: string;
  provider_id: string;
  shg_name: string;
  item_title: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  buyer_org: string;
  delivery_city: string;
  status: OndcOrderStatus;
  created_at: string;
  quote_breakup: OndcQuoteBreakupItem[];
  beckn_confirm_payload: unknown;
};

export function createBecknContext(action: string, transactionId?: string) {
  const now = new Date().toISOString();
  const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
  return {
    domain: "ONDC:RET12",
    country: "IND",
    city: "std:080",
    action,
    core_version: "1.2.0",
    bap_id: "buyer.sakhisetu.in",
    bap_uri: "https://buyer.sakhisetu.in/ondc",
    bpp_id: "esaras.aajeevika.gov.in",
    bpp_uri: "https://esaras.aajeevika.gov.in/ondc",
    transaction_id: transactionId ?? `TXN-ESARAS-${suffix}`,
    message_id: `MSG-${Date.now()}-${suffix}`,
    timestamp: now,
    ttl: "PT30S",
  };
}

export function buildOnSearchItem(item: EsarasCatalogItem) {
  return {
    id: item.ondc_item_id,
    descriptor: {
      name: item.title,
      short_desc: `${item.shg_name} · ${item.district}, ${item.state}`,
      images: item.images,
    },
    price: {
      currency: "INR",
      value: item.unit_price.toFixed(2),
      maximum_value: item.unit_price.toFixed(2),
    },
    quantity: {
      available: { count: item.available_qty },
      minimum: { count: item.moq },
    },
    category_id: item.category,
    fulfillment_id: "F1",
    location_id: item.provider_id,
    tags: [
      {
        code: "origin",
        list: [
          { code: "country", value: "IND" },
          { code: "district", value: item.district },
          { code: "state", value: item.state },
        ],
      },
      {
        code: "esaras_verification",
        list: [{ code: "verified", value: String(item.is_esaras_verified) }],
      },
    ],
  };
}

export function buildOnSearchPayload(items: EsarasCatalogItem[], transactionId?: string) {
  const byProvider = new Map<string, EsarasCatalogItem[]>();
  for (const item of items) {
    const list = byProvider.get(item.provider_id) ?? [];
    list.push(item);
    byProvider.set(item.provider_id, list);
  }

  return {
    context: createBecknContext("on_search", transactionId),
    message: {
      catalog: {
        "bpp/descriptor": {
          name: "eSaras · Saras Aajeevika (DAY-NRLM)",
          short_desc: "Verified Self-Help Group Marketplace on ONDC Retail v1.2",
        },
        "bpp/providers": Array.from(byProvider.entries()).map(([providerId, list]) => ({
          id: providerId,
          descriptor: { name: list[0]?.shg_name ?? providerId },
          locations: [
            {
              id: providerId,
              address: {
                city: list[0]?.district ?? "",
                state: list[0]?.state ?? "",
                country: "IND",
              },
            },
          ],
          items: list.map(buildOnSearchItem),
        })),
      },
    },
  };
}

export function calculateOndcQuote(item: EsarasCatalogItem, quantity: number) {
  const base = item.unit_price * quantity;
  const packaging = Math.max(150, Math.round(base * 0.02));
  const logistics = quantity >= 50 ? 650 : 350;
  const gstRate = item.category === "Food/Spices" ? 0.05 : 0.12;
  const gst = Math.round((base + packaging) * gstRate);
  const total = base + packaging + logistics + gst;

  const breakup: OndcQuoteBreakupItem[] = [
    { title: `${item.title} × ${quantity}`, price: { currency: "INR", value: base.toFixed(2) } },
    { title: "Eco-Packaging & QC Seal", price: { currency: "INR", value: packaging.toFixed(2) } },
    { title: "ONDC Logistics (Surface)", price: { currency: "INR", value: logistics.toFixed(2) } },
    { title: `GST (${Math.round(gstRate * 100)}%)`, price: { currency: "INR", value: gst.toFixed(2) } },
  ];

  return {
    base,
    packaging,
    logistics,
    gst,
    total,
    breakup,
  };
}

export async function simulateBecknLatency() {
  if (process.env.NODE_ENV === "test") return;
  const ms = 300 + Math.floor(Math.random() * 250);
  await new Promise((resolve) => setTimeout(resolve, ms));
}
