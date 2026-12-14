"use client";

import { useState } from "react";
import { Badge, Card, inputClass } from "@/components/ui";
import type { EsarasCatalogItem, OndcOrder, OndcQuoteBreakupItem } from "@/lib/esaras/beckn";

type CheckoutStep = "select" | "init" | "confirmed";

export function BuyerEsarasClient({
  initialItems,
  buyerOrg,
}: {
  initialItems: EsarasCatalogItem[];
  buyerOrg: string;
}) {
  const [items, setItems] = useState<EsarasCatalogItem[]>(initialItems);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [verifiedOnly, setVerifiedOnly] = useState(true);
  const [searching, setSearching] = useState(false);

  // ONDC Bulk Checkout Modal State
  const [activeItem, setActiveItem] = useState<EsarasCatalogItem | null>(null);
  const [qty, setQty] = useState<number>(10);
  const [deliveryCity, setDeliveryCity] = useState("Bengaluru, Karnataka");
  const [step, setStep] = useState<CheckoutStep>("select");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quoteBreakup, setQuoteBreakup] = useState<OndcQuoteBreakupItem[]>([]);
  const [quoteTotal, setQuoteTotal] = useState<number>(0);
  const [confirmedOrder, setConfirmedOrder] = useState<OndcOrder | null>(null);

  const states = Array.from(new Set(initialItems.map((i) => i.state))).sort();

  async function runSearch(next?: {
    q?: string;
    cat?: string;
    st?: string;
    ver?: boolean;
  }) {
    setSearching(true);
    try {
      const res = await fetch("/api/ondc/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: next?.q ?? query,
          category: next?.cat ?? category,
          state: next?.st ?? stateFilter,
          verifiedOnly: next?.ver ?? verifiedOnly,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; items?: EsarasCatalogItem[] };
      if (json.ok && Array.isArray(json.items)) {
        setItems(json.items);
      }
    } finally {
      setSearching(false);
    }
  }

  function openCheckout(item: EsarasCatalogItem) {
    setActiveItem(item);
    setQty(item.moq);
    setStep("select");
    setErrorMsg(null);
    setQuoteBreakup([]);
    setQuoteTotal(0);
    setConfirmedOrder(null);
  }

  async function handleSelectAndInit() {
    if (!activeItem) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const selRes = await fetch("/api/ondc/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ondc_item_id: activeItem.ondc_item_id, quantity: qty }),
      });
      const selJson = (await selRes.json()) as {
        ok?: boolean;
        error?: string;
        transaction_id?: string;
        quote?: { total: number; breakup: OndcQuoteBreakupItem[] };
      };
      if (!selRes.ok || !selJson.ok) {
        setErrorMsg(selJson.error ?? "ONDC select failed");
        return;
      }

      const initRes = await fetch("/api/ondc/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ondc_item_id: activeItem.ondc_item_id,
          quantity: qty,
          buyerOrg,
          deliveryCity,
          transaction_id: selJson.transaction_id,
        }),
      });
      const initJson = (await initRes.json()) as {
        ok?: boolean;
        error?: string;
        quote?: { total: number; breakup: OndcQuoteBreakupItem[] };
      };
      if (!initRes.ok || !initJson.ok || !initJson.quote) {
        setErrorMsg(initJson.error ?? "ONDC init failed");
        return;
      }

      setQuoteBreakup(initJson.quote.breakup);
      setQuoteTotal(initJson.quote.total);
      setStep("init");
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmOrder() {
    if (!activeItem) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/ondc/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ondc_item_id: activeItem.ondc_item_id,
          quantity: qty,
          buyerOrg,
          deliveryCity,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        order?: OndcOrder;
      };
      if (!res.ok || !json.ok || !json.order) {
        setErrorMsg(json.error ?? "ONDC confirm failed");
        return;
      }

      setConfirmedOrder(json.order);
      setStep("confirmed");
      setItems((prev) =>
        prev.map((it) =>
          it.ondc_item_id === activeItem.ondc_item_id
            ? { ...it, available_qty: Math.max(0, it.available_qty - qty) }
            : it,
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-3">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search eSaras products or SHGs..."
            aria-label="Search eSaras catalog"
            className={`${inputClass} max-w-xs`}
          />
          <select
            value={category}
            onChange={(e) => {
              const val = e.target.value;
              setCategory(val);
              void runSearch({ cat: val });
            }}
            aria-label="Filter by category"
            className={`${inputClass} max-w-[200px]`}
          >
            <option value="">All categories</option>
            <option value="Garments/Handloom">Garments/Handloom</option>
            <option value="Handicrafts">Handicrafts</option>
            <option value="Food/Spices">Food/Spices</option>
          </select>
          <select
            value={stateFilter}
            onChange={(e) => {
              const val = e.target.value;
              setStateFilter(val);
              void runSearch({ st: val });
            }}
            aria-label="Filter by state"
            className={`${inputClass} max-w-[180px]`}
          >
            <option value="">All states</option>
            {states.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <label className="flex cursor-pointer items-center gap-2 rounded-[8px] border border-line bg-surface-low px-3 py-2 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={verifiedOnly}
              onChange={(e) => {
                const val = e.target.checked;
                setVerifiedOnly(val);
                void runSearch({ ver: val });
              }}
              className="h-4 w-4"
            />
            eSaras / ONDC Verified
          </label>
          <button
            type="button"
            disabled={searching}
            onClick={() => runSearch()}
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white hover:bg-teal-dark"
          >
            {searching ? "Searching ONDC..." : "Search ONDC"}
          </button>
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.ondc_item_id}
            className="flex flex-col justify-between overflow-hidden rounded-[12px] border border-line bg-card shadow-[0_1px_3px_rgba(27,28,25,0.04)]"
          >
            <div>
              <img
                src={item.images[0] ?? "/images/sample-inspection.jpg"}
                alt={item.title}
                className="h-40 w-full object-cover"
              />
              <div className="space-y-2 p-4">
                <div className="flex flex-wrap items-center gap-1.5">
                  {item.is_esaras_verified ? (
                    <Badge tone="success">✓ eSaras Verified</Badge>
                  ) : null}
                  <Badge tone="info">
                    {item.district}, {item.state}
                  </Badge>
                </div>
                <h2 className="font-display text-lg font-bold text-ink">{item.title}</h2>
                <p className="text-xs text-muted">
                  {item.shg_name} · <span className="font-mono">{item.provider_id}</span>
                </p>
                <div className="flex items-baseline justify-between pt-1">
                  <p className="font-display text-xl font-bold tabular-nums text-teal">
                    ₹{item.unit_price.toLocaleString("en-IN")}
                    <span className="text-xs font-normal text-muted"> / unit</span>
                  </p>
                  <p className="text-xs tabular-nums text-muted">
                    MOQ {item.moq} · {item.available_qty} avail
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-line bg-surface-low/40 p-3.5">
              <button
                type="button"
                onClick={() => openCheckout(item)}
                className="min-h-[42px] w-full rounded-[8px] border border-teal bg-teal px-3 text-sm font-semibold text-white transition-colors hover:bg-teal-dark"
              >
                Order Bulk via ONDC
              </button>
              <a
                href={item.esaras_deep_link}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[40px] w-full items-center justify-center rounded-[8px] border border-line bg-white px-3 text-sm font-semibold text-ink transition-colors hover:bg-surface-low"
              >
                Buy Single Unit on eSaras ↗
              </a>
            </div>
          </div>
        ))}
      </div>

      {activeItem ? (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-lg rounded-[16px] border border-line bg-card p-6 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-teal">ONDC:RET12 · {activeItem.ondc_item_id}</p>
                <h3 className="font-display text-xl font-bold text-ink">{activeItem.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveItem(null)}
                className="rounded-[8px] border border-line px-2.5 py-1 text-sm font-semibold text-muted hover:bg-surface-low"
              >
                ✕
              </button>
            </div>

            {step === "select" ? (
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold text-ink">
                    Quantity (MOQ {activeItem.moq}, max {activeItem.available_qty})
                  </span>
                  <input
                    type="number"
                    min={activeItem.moq}
                    max={activeItem.available_qty}
                    value={qty}
                    onChange={(e) => setQty(Number(e.target.value))}
                    className={inputClass}
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-semibold text-ink">Delivery City</span>
                  <input
                    value={deliveryCity}
                    onChange={(e) => setDeliveryCity(e.target.value)}
                    className={inputClass}
                  />
                </label>
                {errorMsg ? <p className="text-sm font-semibold text-danger">{errorMsg}</p> : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSelectAndInit}
                  className="min-h-[44px] w-full rounded-[8px] border border-teal bg-teal px-4 font-semibold text-white hover:bg-teal-dark disabled:opacity-60"
                >
                  {busy ? "Fetching ONDC Quote (select → init)..." : "Get ONDC Quote"}
                </button>
              </div>
            ) : null}

            {step === "init" ? (
              <div className="mt-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">
                  ONDC on_init Quote Breakup
                </p>
                <dl className="space-y-1.5 rounded-[10px] border border-line bg-surface-low p-3 text-sm">
                  {quoteBreakup.map((row) => (
                    <div key={row.title} className="flex justify-between gap-2">
                      <dt className="text-muted">{row.title}</dt>
                      <dd className="font-mono tabular-nums text-ink">₹{row.price.value}</dd>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-line pt-2 text-base font-bold">
                    <dt>Total Payable</dt>
                    <dd className="font-mono tabular-nums text-teal">
                      ₹{quoteTotal.toLocaleString("en-IN")}
                    </dd>
                  </div>
                </dl>
                {errorMsg ? <p className="text-sm font-semibold text-danger">{errorMsg}</p> : null}
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setStep("select")}
                    className="min-h-[44px] flex-1 rounded-[8px] border border-line bg-white font-semibold text-ink"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleConfirmOrder}
                    className="min-h-[44px] flex-1 rounded-[8px] border border-teal bg-teal font-semibold text-white hover:bg-teal-dark disabled:opacity-60"
                  >
                    {busy ? "Confirming..." : "Confirm ONDC Order"}
                  </button>
                </div>
              </div>
            ) : null}

            {step === "confirmed" && confirmedOrder ? (
              <div className="mt-4 space-y-3">
                <div className="rounded-[10px] border border-success/40 bg-emerald-soft/50 p-4">
                  <p className="font-display text-base font-bold text-[#00391d]">
                    ONDC Order Confirmed!
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold text-[#00391d]">
                    {confirmedOrder.ondc_order_id}
                  </p>
                  <p className="mt-1 text-xs text-[#00391d]">
                    Synced to {confirmedOrder.shg_name}&apos;s Leader Portal incoming orders feed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveItem(null)}
                  className="min-h-[44px] w-full rounded-[8px] border border-teal bg-teal font-semibold text-white"
                >
                  Done
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
