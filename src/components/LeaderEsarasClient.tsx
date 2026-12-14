"use client";

import { useState } from "react";
import { Badge, Card } from "@/components/ui";
import type { EsarasCatalogItem, OndcOrder, OndcOrderStatus } from "@/lib/esaras/beckn";

export type VerifiedBatch = {
  batchCode: string;
  title: string;
  category: "Garments/Handloom" | "Handicrafts" | "Food/Spices";
  unitPrice: number;
  moq: number;
  availableQty: number;
  shgName: string;
  providerId: string;
  district: string;
  state: string;
  qualityPassed: boolean;
  packagingVerified: boolean;
};

const ORDER_STATUS_TONE: Record<OndcOrderStatus, "warning" | "info" | "gold" | "success"> = {
  PENDING: "warning",
  ACCEPTED: "info",
  PACKED: "gold",
  READY_FOR_DISPATCH: "success",
};

export function LeaderEsarasClient({
  batches,
  initialCatalog,
  initialOrders,
}: {
  batches: VerifiedBatch[];
  initialCatalog: EsarasCatalogItem[];
  initialOrders: OndcOrder[];
}) {
  const [catalog, setCatalog] = useState<EsarasCatalogItem[]>(initialCatalog);
  const [orders, setOrders] = useState<OndcOrder[]>(initialOrders);
  const [publishing, setPublishing] = useState<string | null>(null);
  const [updatingOrder, setUpdatingOrder] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [openLogId, setOpenLogId] = useState<string | null>(null);

  function findPublished(batchCode: string): EsarasCatalogItem | undefined {
    const expectedId = `ESARAS-${batchCode.replace(/[^A-Za-z0-9-]/g, "").toUpperCase()}`;
    return catalog.find((item) => item.ondc_item_id === expectedId);
  }

  async function handlePublish(batch: VerifiedBatch) {
    setPublishing(batch.batchCode);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/esaras/publish-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        item?: EsarasCatalogItem;
        becknPayload?: unknown;
      };
      if (!res.ok || !json.ok || !json.item) {
        setStatusMsg(json.error ?? "Failed to publish batch");
        return;
      }
      const savedItem: EsarasCatalogItem = {
        ...json.item,
        beckn_log: json.becknPayload,
      };
      setCatalog((prev) => {
        const idx = prev.findIndex((x) => x.ondc_item_id === savedItem.ondc_item_id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = savedItem;
          return next;
        }
        return [savedItem, ...prev];
      });
      setOpenLogId(savedItem.ondc_item_id);
      setStatusMsg(`Published ${savedItem.title} to eSaras (ONDC ACK received).`);
    } finally {
      setPublishing(null);
    }
  }

  async function handleOrderStatus(orderId: string, nextStatus: OndcOrderStatus) {
    setUpdatingOrder(orderId);
    try {
      const res = await fetch("/api/ondc/order-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ondc_order_id: orderId, status: nextStatus }),
      });
      const json = (await res.json()) as { ok?: boolean; order?: OndcOrder };
      if (res.ok && json.ok && json.order) {
        setOrders((prev) => prev.map((o) => (o.ondc_order_id === orderId ? json.order! : o)));
      }
    } finally {
      setUpdatingOrder(null);
    }
  }

  return (
    <div className="space-y-6">
      {statusMsg ? (
        <div className="rounded-[12px] border border-teal/30 bg-surface-variant/60 px-4 py-3 text-sm font-semibold text-ink">
          {statusMsg}
        </div>
      ) : null}

      <Card
        title="Publish Verified Batch to eSaras (ONDC Retail v1.2)"
        subtitle="Quality-checked SHG batches ready for Saras Aajeevika & ONDC discovery"
      >
        <div className="space-y-3">
          {batches.map((batch) => {
            const published = findPublished(batch.batchCode);
            const isOpen = published && openLogId === published.ondc_item_id;
            return (
              <div
                key={batch.batchCode}
                className="rounded-[10px] border border-line bg-surface-low/50 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-display text-base font-bold text-ink">{batch.title}</p>
                      <Badge tone={published ? "success" : "neutral"}>
                        {published ? "Live on eSaras" : "Ready to Publish"}
                      </Badge>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted">
                      {batch.batchCode} · {batch.category} · {batch.availableQty} units · ₹
                      {batch.unitPrice}/unit · MOQ {batch.moq}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={publishing === batch.batchCode}
                      onClick={() => handlePublish(batch)}
                      className="min-h-[40px] rounded-[8px] border border-teal bg-teal px-3.5 text-sm font-semibold text-white transition-colors hover:bg-teal-dark disabled:opacity-60"
                    >
                      {publishing === batch.batchCode
                        ? "Publishing to ONDC..."
                        : published
                          ? "Re-sync to eSaras"
                          : "Publish to eSaras (ONDC)"}
                    </button>

                    {published ? (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenLogId(isOpen ? null : published.ondc_item_id)
                        }
                        className="min-h-[40px] rounded-[8px] border border-line bg-white px-3 text-xs font-semibold text-ink hover:bg-surface-low"
                      >
                        {isOpen ? "Hide Beckn JSON" : "View Beckn JSON Log"}
                      </button>
                    ) : null}
                  </div>
                </div>

                {isOpen && published?.beckn_log ? (
                  <pre className="mt-3 max-h-72 overflow-auto rounded-[8px] bg-[#131411] p-3 font-mono text-xs text-[#9ed1bd]">
                    {JSON.stringify(published.beckn_log, null, 2)}
                  </pre>
                ) : null}
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="Incoming eSaras / ONDC Orders Feed"
        subtitle="Live retail & bulk orders synced from ONDC Buyer Apps"
      >
        {orders.length === 0 ? (
          <p className="text-sm text-muted">No incoming ONDC orders yet.</p>
        ) : (
          <div className="space-y-3">
            {orders.map((order) => {
              const isOpen = openLogId === order.ondc_order_id;
              return (
                <div
                  key={order.ondc_order_id}
                  className="rounded-[10px] border border-line bg-white p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-mono text-sm font-bold text-teal">
                          {order.ondc_order_id}
                        </p>
                        <Badge tone={ORDER_STATUS_TONE[order.status]}>{order.status}</Badge>
                      </div>
                      <p className="mt-1 font-display font-bold text-ink">{order.item_title}</p>
                      <p className="text-sm text-muted">
                        Buyer: {order.buyer_org} ({order.delivery_city}) · {order.quantity} units ·{" "}
                        <span className="font-bold tabular-nums text-ink">
                          ₹{order.total_amount.toLocaleString("en-IN")}
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {order.status === "PENDING" ? (
                        <button
                          type="button"
                          disabled={updatingOrder === order.ondc_order_id}
                          onClick={() => handleOrderStatus(order.ondc_order_id, "ACCEPTED")}
                          className="min-h-[38px] rounded-[8px] border border-teal bg-teal px-3 text-xs font-semibold text-white hover:bg-teal-dark"
                        >
                          Accept
                        </button>
                      ) : null}
                      {order.status === "ACCEPTED" ? (
                        <button
                          type="button"
                          disabled={updatingOrder === order.ondc_order_id}
                          onClick={() => handleOrderStatus(order.ondc_order_id, "PACKED")}
                          className="min-h-[38px] rounded-[8px] border border-marigold bg-gold-soft px-3 text-xs font-semibold text-ink"
                        >
                          Mark Packed
                        </button>
                      ) : null}
                      {order.status === "PACKED" ? (
                        <button
                          type="button"
                          disabled={updatingOrder === order.ondc_order_id}
                          onClick={() =>
                            handleOrderStatus(order.ondc_order_id, "READY_FOR_DISPATCH")
                          }
                          className="min-h-[38px] rounded-[8px] border border-success bg-success px-3 text-xs font-semibold text-white"
                        >
                          Ready for Dispatch
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setOpenLogId(isOpen ? null : order.ondc_order_id)}
                        className="min-h-[38px] rounded-[8px] border border-line bg-surface-low px-3 text-xs font-semibold text-ink"
                      >
                        {isOpen ? "Hide Beckn JSON" : "View Beckn JSON Log"}
                      </button>
                    </div>
                  </div>

                  {isOpen ? (
                    <pre className="mt-3 max-h-72 overflow-auto rounded-[8px] bg-[#131411] p-3 font-mono text-xs text-[#9ed1bd]">
                      {JSON.stringify(order.beckn_confirm_payload, null, 2)}
                    </pre>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
