"use client";

import { useMemo, useState } from "react";
import { saveProductAction } from "@/app/actions/leader";
import { calculateSmartPrice } from "@/lib/services/pricing";
import { inputClass } from "@/components/ui";

export function SmartPricingForm() {
  const [material, setMaterial] = useState("150");
  const [labour, setLabour] = useState("100");
  const [packaging, setPackaging] = useState("15");
  const [transport, setTransport] = useState("15");
  const [overhead, setOverhead] = useState("10");
  const [marginPct, setMarginPct] = useState("20");
  const [manualPrice, setManualPrice] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageError, setImageError] = useState<string | null>(null);

  const pricing = useMemo(() => {
    const toPaise = (v: string) => Math.max(0, Math.round((Number(v) || 0) * 100));
    return calculateSmartPrice({
      materialPaise: toPaise(material),
      labourPaise: toPaise(labour),
      packagingPaise: toPaise(packaging),
      transportPaise: toPaise(transport),
      overheadPaise: toPaise(overhead),
      marginPct: Number(marginPct) || 0,
    });
  }, [material, labour, packaging, transport, overhead, marginPct]);

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setImageError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setImageError("Please select an image file (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 1_200_000) {
      setImageError("Image must be under 1.2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setImageUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  return (
    <form action={saveProductAction} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Product Name *</label>
          <input name="name" required placeholder="e.g. Handloom Cotton Kurta" className={inputClass} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Category</label>
          <select name="category" className={inputClass}>
            <option value="GARMENTS">Garments &amp; Handloom</option>
            <option value="FOOD">Food &amp; Spices</option>
            <option value="HANDICRAFTS">Handicrafts</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Unit Label</label>
          <input name="unitLabel" defaultValue="piece" placeholder="piece / kg / box" className={inputClass} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Available Stock</label>
          <input name="stockQty" type="number" min="0" defaultValue="50" className={inputClass} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Minimum Order Qty (MOQ)</label>
          <input name="moq" type="number" min="1" defaultValue="10" className={inputClass} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Material Specifications</label>
          <input name="materialSpec" placeholder="e.g. 60s organic cotton, natural dye" className={inputClass} />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Product Description</label>
          <textarea
            name="description"
            rows={2}
            placeholder="Describe craftsmanship, quality, and usage for buyers..."
            className={inputClass}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-semibold text-muted">Raw Material Requirements</label>
          <textarea
            name="rawMaterials"
            rows={2}
            placeholder="e.g. Cotton fabric 1.8m/pc, wooden buttons, thread"
            className={inputClass}
          />
        </div>
      </div>

      {/* Product Photo Upload */}
      <div className="rounded-[10px] border border-line bg-surface-low/50 p-3">
        <label className="mb-1 block text-xs font-bold text-ink">Product Photo Upload (Optional)</label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="text-xs text-muted file:mr-2 file:rounded-[8px] file:border file:border-teal file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-teal"
          />
          <input type="hidden" name="imageUrl" value={imageUrl} />
          {imageUrl ? (
            <img src={imageUrl} alt="Preview" className="h-14 w-14 rounded-[8px] border border-line object-cover" />
          ) : null}
        </div>
        {imageError ? <p className="mt-1 text-xs font-semibold text-danger">{imageError}</p> : null}
      </div>

      {/* Smart Product Pricing Calculator */}
      <div className="rounded-[10px] border border-teal/30 bg-[#eef5f3]/60 p-4">
        <p className="font-display text-sm font-bold text-teal">
          Smart Product Pricing Calculator (Per Unit ₹)
        </p>
        <p className="mb-3 text-xs text-muted">
          Enter your unit costs and desired profit margin to calculate a fair, transparent selling price.
        </p>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Raw Material (₹)</label>
            <input
              name="material"
              type="number"
              min="0"
              step="0.01"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Labour (₹)</label>
            <input
              name="labour"
              type="number"
              min="0"
              step="0.01"
              value={labour}
              onChange={(e) => setLabour(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Packaging (₹)</label>
            <input
              name="packaging"
              type="number"
              min="0"
              step="0.01"
              value={packaging}
              onChange={(e) => setPackaging(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Transport (₹)</label>
            <input
              name="transport"
              type="number"
              min="0"
              step="0.01"
              value={transport}
              onChange={(e) => setTransport(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Operations (₹)</label>
            <input
              name="overhead"
              type="number"
              min="0"
              step="0.01"
              value={overhead}
              onChange={(e) => setOverhead(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-muted">Profit Margin (%)</label>
            <input
              name="marginPct"
              type="number"
              min="0"
              max="80"
              value={marginPct}
              onChange={(e) => setMarginPct(e.target.value)}
              className={inputClass}
            />
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-line bg-white p-3">
          <div className="space-y-0.5 text-xs">
            <p className="text-muted">
              Production Cost:{" "}
              <span className="font-bold text-ink">₹{(pricing.totalCostPaise / 100).toFixed(2)}</span> ·
              Estimated Profit:{" "}
              <span className="font-bold text-teal">₹{(pricing.marginPaise / 100).toFixed(2)}</span>
            </p>
            <p className="font-mono text-[11px] text-muted">{pricing.formula}</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] font-semibold uppercase text-muted">Suggested Price</p>
            <p className="font-display text-xl font-bold text-teal">
              ₹{(pricing.suggestedPricePaise / 100).toFixed(2)}
            </p>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
          <div className="w-full sm:w-56">
            <label className="mb-1 block text-xs font-semibold text-muted">
              Final Selling Price (₹) — optional override
            </label>
            <input
              name="price"
              type="number"
              min="1"
              step="0.01"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
              placeholder={(pricing.suggestedPricePaise / 100).toFixed(2)}
              className={inputClass}
            />
          </div>
          <button
            type="submit"
            className="min-h-[48px] rounded-[8px] border border-teal bg-teal px-6 text-base font-bold text-white hover:bg-teal-dark"
          >
            Save Product to Catalogue
          </button>
        </div>
      </div>
    </form>
  );
}
