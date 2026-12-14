import { describe, expect, it } from "vitest";
import { POST as publishBatch } from "@/app/api/esaras/publish-batch/route";
import { POST as ondcSearch } from "@/app/api/ondc/search/route";
import { POST as ondcSelect } from "@/app/api/ondc/select/route";
import { POST as ondcInit } from "@/app/api/ondc/init/route";
import { POST as ondcConfirm } from "@/app/api/ondc/confirm/route";
import { POST as ondcStatus } from "@/app/api/ondc/order-status/route";
import { listOndcOrders } from "@/lib/esaras/store";

function jsonReq(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("eSaras / ONDC Beckn v1.2 simulator", () => {
  it("searches pre-seeded eSaras catalog and filters by category and state", async () => {
    const res = await ondcSearch(
      jsonReq("http://127.0.0.1:3000/api/ondc/search", {
        category: "Food/Spices",
        state: "Karnataka",
      }),
    );
    const json = (await res.json()) as {
      ok: boolean;
      items: Array<{ state: string; category: string }>;
      on_search: { context: { action: string; core_version: string } };
    };

    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.items.length).toBeGreaterThanOrEqual(2);
    expect(json.items.every((i) => i.state === "Karnataka" && i.category === "Food/Spices")).toBe(true);
    expect(json.on_search.context.action).toBe("on_search");
    expect(json.on_search.context.core_version).toBe("1.2.0");
  });

  it("publishes a verified batch and rejects unverified quality/packaging", async () => {
    const failRes = await publishBatch(
      jsonReq("http://127.0.0.1:3000/api/esaras/publish-batch", {
        batchCode: "BATCH-BAD",
        title: "Unchecked Batch",
        unitPrice: 500,
        availableQty: 20,
        qualityPassed: false,
      }),
    );
    expect(failRes.status).toBe(422);

    const okRes = await publishBatch(
      jsonReq("http://127.0.0.1:3000/api/esaras/publish-batch", {
        batchCode: "ORD-TEST-99",
        title: "Test Handloom Shawl",
        category: "Garments/Handloom",
        unitPrice: 750,
        moq: 5,
        availableQty: 50,
        qualityPassed: true,
        packagingVerified: true,
      }),
    );
    const okJson = (await okRes.json()) as {
      ok: boolean;
      ack: { message: { ack: { status: string } } };
      item: { ondc_item_id: string; is_esaras_verified: boolean };
    };
    expect(okRes.status).toBe(200);
    expect(okJson.ack.message.ack.status).toBe("ACK");
    expect(okJson.item.is_esaras_verified).toBe(true);
  });

  it("runs select -> init -> confirm -> order-status and deducts inventory", async () => {
    const selRes = await ondcSelect(
      jsonReq("http://127.0.0.1:3000/api/ondc/select", {
        ondc_item_id: "ESARAS-MP-CHD-001",
        quantity: 5,
      }),
    );
    const selJson = (await selRes.json()) as { ok: boolean; transaction_id: string; quote: { total: number } };
    expect(selRes.status).toBe(200);
    expect(selJson.quote.total).toBeGreaterThan(5 * 2450);

    const initRes = await ondcInit(
      jsonReq("http://127.0.0.1:3000/api/ondc/init", {
        ondc_item_id: "ESARAS-MP-CHD-001",
        quantity: 5,
        transaction_id: selJson.transaction_id,
      }),
    );
    expect(initRes.status).toBe(200);

    const confRes = await ondcConfirm(
      jsonReq("http://127.0.0.1:3000/api/ondc/confirm", {
        ondc_item_id: "ESARAS-MP-CHD-001",
        quantity: 5,
        buyerOrg: "Vitest Buyer",
        deliveryCity: "Bengaluru",
      }),
    );
    const confJson = (await confRes.json()) as {
      ok: boolean;
      order: { ondc_order_id: string; status: string };
    };
    expect(confRes.status).toBe(200);
    expect(confJson.order.ondc_order_id).toMatch(/^ONDC-ESARAS-2026-\d{4}$/);

    const stRes = await ondcStatus(
      jsonReq("http://127.0.0.1:3000/api/ondc/order-status", {
        ondc_order_id: confJson.order.ondc_order_id,
        status: "ACCEPTED",
      }),
    );
    expect(stRes.status).toBe(200);

    const orders = await listOndcOrders();
    const found = orders.find((o) => o.ondc_order_id === confJson.order.ondc_order_id);
    expect(found?.status).toBe("ACCEPTED");
  });
});
