import { assertPaise, percentOf } from "./money";

/**
 * Quote = raw materials + labour (product cost) + transport + margin, where
 * margin is a percentage of PRICE (not of cost). The platform fee is added ON
 * TOP of the price as its own line and never reduces what members are paid.
 *
 * price = ceil(cost / (1 - marginPct/100))
 * margin = price - cost
 */
export type QuoteInput = {
  materialPaise: number;
  labourPaise: number;
  transportPaise?: number;
  marginPct: number;
  feePct: number;
};

export type QuoteResult = {
  materialPaise: number;
  labourPaise: number;
  transportPaise: number;
  costPaise: number;
  marginPct: number;
  marginPaise: number;
  pricePaise: number;
  feePct: number;
  feePaise: number;
  totalPaise: number;
  /** Plain-words formula shown to the buyer. */
  formula: string;
};

export function computeQuote(input: QuoteInput): QuoteResult {
  const materialPaise = assertPaise(input.materialPaise, "material");
  const labourPaise = assertPaise(input.labourPaise, "labour");
  const transportPaise = assertPaise(input.transportPaise ?? 0, "transport");
  if (!Number.isInteger(input.marginPct) || input.marginPct < 0 || input.marginPct >= 100) {
    throw new Error("marginPct must be an integer between 0 and 99");
  }
  if (!Number.isInteger(input.feePct) || input.feePct < 0 || input.feePct > 30) {
    throw new Error("feePct must be an integer between 0 and 30");
  }

  const costPaise = materialPaise + labourPaise + transportPaise;
  const pricePaise = Math.ceil((costPaise * 100) / (100 - input.marginPct));
  const marginPaise = pricePaise - costPaise;
  const feePaise = percentOf(pricePaise, input.feePct);
  const totalPaise = pricePaise + feePaise;

  return {
    materialPaise,
    labourPaise,
    transportPaise,
    costPaise,
    marginPct: input.marginPct,
    marginPaise,
    pricePaise,
    feePct: input.feePct,
    feePaise,
    totalPaise,
    formula: `price = (materials + labour + transport) / (1 - ${input.marginPct}%) = (${materialPaise} + ${labourPaise} + ${transportPaise}) / ${(100 - input.marginPct) / 100} = ${pricePaise} paise; total = price + ${input.feePct}% fee = ${totalPaise} paise`,
  };
}

/** Advance is 30-50% of the invoice total, chosen by the buyer at sample approval. */
export function splitAdvanceBalance(totalPaise: number, advancePct: number) {
  assertPaise(totalPaise, "total");
  if (!Number.isInteger(advancePct) || advancePct < 30 || advancePct > 50) {
    throw new Error("advancePct must be between 30 and 50");
  }
  const advancePaise = percentOf(totalPaise, advancePct);
  return { advancePaise, balancePaise: totalPaise - advancePaise };
}
