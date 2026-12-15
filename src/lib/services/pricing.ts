/**
 * Smart Product Pricing calculator for SHG products and bulk quotes.
 * All money values are integer paise to avoid floating-point rounding drift.
 */

export type SmartPricingInput = {
  materialPaise: number;
  labourPaise: number;
  packagingPaise?: number;
  transportPaise?: number;
  overheadPaise?: number;
  marginPct: number;
};

export type SmartPricingResult = {
  materialPaise: number;
  labourPaise: number;
  packagingPaise: number;
  transportPaise: number;
  overheadPaise: number;
  totalCostPaise: number;
  marginPct: number;
  marginPaise: number;
  suggestedPricePaise: number;
  formula: string;
};

function nonNegInt(value: number | undefined): number {
  if (!Number.isFinite(value ?? 0)) return 0;
  return Math.max(0, Math.round(value ?? 0));
}

/**
 * Computes transparent unit or batch pricing from cost components + target margin %.
 * Uses gross-margin pricing: price = cost / (1 - marginPct / 100), matching SakhiSetu quotes.
 */
export function calculateSmartPrice(input: SmartPricingInput): SmartPricingResult {
  const materialPaise = nonNegInt(input.materialPaise);
  const labourPaise = nonNegInt(input.labourPaise);
  const packagingPaise = nonNegInt(input.packagingPaise);
  const transportPaise = nonNegInt(input.transportPaise);
  const overheadPaise = nonNegInt(input.overheadPaise);

  const rawMargin = Number.isFinite(input.marginPct) ? Math.round(input.marginPct) : 20;
  const marginPct = Math.min(80, Math.max(0, rawMargin));

  const totalCostPaise =
    materialPaise + labourPaise + packagingPaise + transportPaise + overheadPaise;

  const suggestedPricePaise =
    totalCostPaise === 0
      ? 0
      : marginPct === 0
        ? totalCostPaise
        : Math.ceil((totalCostPaise * 100) / (100 - marginPct));

  const marginPaise = Math.max(0, suggestedPricePaise - totalCostPaise);
  const formula =
    `Cost ₹${(totalCostPaise / 100).toFixed(2)} ` +
    `(Mat ₹${(materialPaise / 100).toFixed(2)} + Lab ₹${(labourPaise / 100).toFixed(2)} + ` +
    `Pkg ₹${(packagingPaise / 100).toFixed(2)} + Trn ₹${(transportPaise / 100).toFixed(2)} + ` +
    `Ops ₹${(overheadPaise / 100).toFixed(2)}) ÷ (1 - ${marginPct}%) = ` +
    `₹${(suggestedPricePaise / 100).toFixed(2)}`;

  return {
    materialPaise,
    labourPaise,
    packagingPaise,
    transportPaise,
    overheadPaise,
    totalCostPaise,
    marginPct,
    marginPaise,
    suggestedPricePaise,
    formula,
  };
}
