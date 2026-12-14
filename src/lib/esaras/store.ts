import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildOnSearchPayload,
  calculateOndcQuote,
  createBecknContext,
  type EsarasCatalogItem,
  type OndcOrder,
  type OndcOrderStatus,
} from "./beckn";

const STORE_FILE = path.join(os.tmpdir(), "sakhisetu-esaras-ondc-store.json");

type StoreData = {
  catalog: EsarasCatalogItem[];
  orders: OndcOrder[];
};

const SEED_CATALOG: EsarasCatalogItem[] = [
  {
    ondc_item_id: "ESARAS-MP-CHD-001",
    provider_id: "SHG-MP-ASH-01",
    shg_name: "Narmada Bunkar Samiti",
    district: "Ashoknagar",
    state: "Madhya Pradesh",
    title: "Chanderi Handloom Silk-Cotton Saree",
    category: "Garments/Handloom",
    unit_price: 2450,
    moq: 5,
    available_qty: 60,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/chanderi-handloom-saree",
    published_at: "2026-12-01T09:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-TG-IKT-002",
    provider_id: "SHG-TG-YAD-02",
    shg_name: "Pochampally Mahila Weavers",
    district: "Yadadri Bhuvanagiri",
    state: "Telangana",
    title: "Pochampally Ikat Cotton Dupatta & Stole Set",
    category: "Garments/Handloom",
    unit_price: 890,
    moq: 10,
    available_qty: 140,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/pochampally-ikat-stole",
    published_at: "2026-12-01T09:15:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-KA-KRT-003",
    provider_id: "SHG-KA-HAS-01",
    shg_name: "Shakti Mahila Sangha",
    district: "Hassan",
    state: "Karnataka",
    title: "Handloom Cotton Kurtas (Block-Print)",
    category: "Garments/Handloom",
    unit_price: 680,
    moq: 15,
    available_qty: 220,
    images: ["/images/login-hero.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/handloom-cotton-kurtas",
    published_at: "2026-12-02T10:30:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-BR-MAD-004",
    provider_id: "SHG-BR-MAD-03",
    shg_name: "Mithila Kala Sakhi Mandal",
    district: "Madhubani",
    state: "Bihar",
    title: "Madhubani Hand-Painted Canvas Art (Framed)",
    category: "Handicrafts",
    unit_price: 1350,
    moq: 5,
    available_qty: 45,
    images: ["/images/login-hero.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/madhubani-painting-canvas",
    published_at: "2026-12-02T11:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-KA-TOY-005",
    provider_id: "SHG-KA-RAM-04",
    shg_name: "Cauvery Craft Women SHG",
    district: "Ramanagara",
    state: "Karnataka",
    title: "Channapatna Lacquerware Wooden Toys (6-Piece Set)",
    category: "Handicrafts",
    unit_price: 540,
    moq: 20,
    available_qty: 180,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/channapatna-wooden-toys",
    published_at: "2026-12-03T08:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-KA-HNY-006",
    provider_id: "SHG-KA-KOD-05",
    shg_name: "Kodagu Vanadhana SHG",
    district: "Kodagu",
    state: "Karnataka",
    title: "Coorg Wild Forest Raw Honey (500g Glass Jar)",
    category: "Food/Spices",
    unit_price: 420,
    moq: 24,
    available_qty: 300,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/coorg-wild-forest-honey",
    published_at: "2026-12-03T12:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-OR-TUR-007",
    provider_id: "SHG-OR-KAN-06",
    shg_name: "Kandhamal Spice Sakhi SHG",
    district: "Kandhamal",
    state: "Odisha",
    title: "Organic Lakadong & Kandhamal Turmeric Powder (1kg)",
    category: "Food/Spices",
    unit_price: 310,
    moq: 30,
    available_qty: 400,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/organic-turmeric-powder",
    published_at: "2026-12-04T09:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-KA-MIL-008",
    provider_id: "SHG-KA-HAS-01",
    shg_name: "Shakti Mahila Sangha",
    district: "Hassan",
    state: "Karnataka",
    title: "Ragi & Jowar Baked Millet Cookies (250g Pack)",
    category: "Food/Spices",
    unit_price: 165,
    moq: 40,
    available_qty: 500,
    images: ["/images/sample-inspection.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/millet-cookies-pack",
    published_at: "2026-12-04T14:00:00.000Z",
  },
  {
    ondc_item_id: "ESARAS-AS-BAM-009",
    provider_id: "SHG-AS-JOR-07",
    shg_name: "Brahmaputra Cane & Bamboo SHG",
    district: "Jorhat",
    state: "Assam",
    title: "Handwoven Bamboo Storage Basket Set",
    category: "Handicrafts",
    unit_price: 620,
    moq: 10,
    available_qty: 95,
    images: ["/images/login-hero.jpg"],
    is_esaras_verified: true,
    esaras_deep_link: "https://esaras.in/product/bamboo-storage-basket-set",
    published_at: "2026-12-04T16:00:00.000Z",
  },
];

function createInitialStore(): StoreData {
  const catalog = SEED_CATALOG.map((item) => ({
    ...item,
    beckn_log: buildOnSearchPayload([item]),
  }));

  const sampleItem = catalog[2]!;
  const quote = calculateOndcQuote(sampleItem, 25);
  const seedOrder: OndcOrder = {
    ondc_order_id: "ONDC-ESARAS-2026-1041",
    ondc_item_id: sampleItem.ondc_item_id,
    provider_id: sampleItem.provider_id,
    shg_name: sampleItem.shg_name,
    item_title: sampleItem.title,
    quantity: 25,
    unit_price: sampleItem.unit_price,
    total_amount: quote.total,
    buyer_org: "Ananya Traders",
    delivery_city: "Bengaluru, Karnataka",
    status: "PENDING",
    created_at: "2026-12-05T08:30:00.000Z",
    quote_breakup: quote.breakup,
    beckn_confirm_payload: {
      context: createBecknContext("on_confirm"),
      message: {
        order: {
          id: "ONDC-ESARAS-2026-1041",
          state: "Created",
          provider: { id: sampleItem.provider_id },
          items: [{ id: sampleItem.ondc_item_id, quantity: { count: 25 } }],
          quote: {
            price: { currency: "INR", value: quote.total.toFixed(2) },
            breakup: quote.breakup,
          },
        },
      },
    },
  };

  return { catalog, orders: [seedOrder] };
}

async function readStore(): Promise<StoreData> {
  try {
    const raw = await fs.readFile(STORE_FILE, "utf8");
    const parsed = JSON.parse(raw) as StoreData;
    if (Array.isArray(parsed.catalog) && Array.isArray(parsed.orders)) {
      return parsed;
    }
  } catch {
    // Initialize store on first read
  }
  const initial = createInitialStore();
  await writeStore(initial);
  return initial;
}

async function writeStore(data: StoreData): Promise<void> {
  await fs.writeFile(STORE_FILE, JSON.stringify(data, null, 2), "utf8");
}

export async function listEsarasCatalog(filters?: {
  query?: string;
  category?: string;
  state?: string;
  verifiedOnly?: boolean;
}): Promise<EsarasCatalogItem[]> {
  const store = await readStore();
  const q = (filters?.query ?? "").trim().toLowerCase();
  const category = (filters?.category ?? "").trim();
  const state = (filters?.state ?? "").trim();

  return store.catalog.filter((item) => {
    if (filters?.verifiedOnly && !item.is_esaras_verified) return false;
    if (category && item.category !== category) return false;
    if (state && item.state !== state) return false;
    if (q) {
      const hay = `${item.title} ${item.shg_name} ${item.district} ${item.state} ${item.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export async function getEsarasItem(ondcItemId: string): Promise<EsarasCatalogItem | null> {
  const store = await readStore();
  return store.catalog.find((item) => item.ondc_item_id === ondcItemId) ?? null;
}

export async function publishBatchToEsaras(item: EsarasCatalogItem): Promise<EsarasCatalogItem> {
  const store = await readStore();
  const existingIdx = store.catalog.findIndex((row) => row.ondc_item_id === item.ondc_item_id);
  const withLog: EsarasCatalogItem = {
    ...item,
    beckn_log: buildOnSearchPayload([item]),
  };
  if (existingIdx >= 0) {
    store.catalog[existingIdx] = withLog;
  } else {
    store.catalog.unshift(withLog);
  }
  await writeStore(store);
  return withLog;
}

export async function listOndcOrders(): Promise<OndcOrder[]> {
  const store = await readStore();
  return store.orders;
}

export async function createOndcOrder(input: {
  ondc_item_id: string;
  quantity: number;
  buyer_org: string;
  delivery_city: string;
}): Promise<OndcOrder> {
  const store = await readStore();
  const idx = store.catalog.findIndex((item) => item.ondc_item_id === input.ondc_item_id);
  if (idx < 0) throw new Error("ITEM_NOT_FOUND");
  const item = store.catalog[idx]!;
  if (input.quantity < item.moq) throw new Error(`MIN_MOQ_${item.moq}`);
  if (input.quantity > item.available_qty) throw new Error("INSUFFICIENT_INVENTORY");

  const quote = calculateOndcQuote(item, input.quantity);
  const rand = Math.floor(1000 + Math.random() * 9000);
  const orderId = `ONDC-ESARAS-2026-${rand}`;

  const confirmPayload = {
    context: createBecknContext("on_confirm"),
    message: {
      order: {
        id: orderId,
        state: "Created",
        provider: { id: item.provider_id, descriptor: { name: item.shg_name } },
        items: [{ id: item.ondc_item_id, quantity: { count: input.quantity } }],
        billing: { name: input.buyer_org },
        fulfillments: [
          {
            id: "F1",
            type: "Delivery",
            end: { location: { address: { city: input.delivery_city, country: "IND" } } },
          },
        ],
        quote: {
          price: { currency: "INR", value: quote.total.toFixed(2) },
          breakup: quote.breakup,
        },
      },
    },
  };

  const order: OndcOrder = {
    ondc_order_id: orderId,
    ondc_item_id: item.ondc_item_id,
    provider_id: item.provider_id,
    shg_name: item.shg_name,
    item_title: item.title,
    quantity: input.quantity,
    unit_price: item.unit_price,
    total_amount: quote.total,
    buyer_org: input.buyer_org,
    delivery_city: input.delivery_city,
    status: "PENDING",
    created_at: new Date().toISOString(),
    quote_breakup: quote.breakup,
    beckn_confirm_payload: confirmPayload,
  };

  store.catalog[idx] = {
    ...item,
    available_qty: item.available_qty - input.quantity,
  };
  store.orders.unshift(order);
  await writeStore(store);
  return order;
}

export async function updateOndcOrderStatus(
  orderId: string,
  status: OndcOrderStatus,
): Promise<OndcOrder> {
  const store = await readStore();
  const idx = store.orders.findIndex((o) => o.ondc_order_id === orderId);
  if (idx < 0) throw new Error("ORDER_NOT_FOUND");
  const updated: OndcOrder = { ...store.orders[idx]!, status };
  store.orders[idx] = updated;
  await writeStore(store);
  return updated;
}
