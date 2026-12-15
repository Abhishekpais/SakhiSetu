import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { AuthUser } from "@/lib/session";

export type NegotiationCostInput = {
  quantity: number;
  materialPaise: number;
  labourPaise: number;
  packagingPaise: number;
  transportPaise: number;
  otherPaise: number;
  wastagePct: number;
  marginPct: number;
  buyerOfferPaise: number;
};

export type NegotiationAnalysis = {
  totalCostPaise: number;
  wastagePaise: number;
  costPerUnitPaise: number;
  shgSuggestedTotalPaise: number;
  aiSuggestedMinPaise: number;
  aiSuggestedMaxPaise: number;
  expectedGrossProfitPaise: number;
  expectedMarginPct: number;
  belowCost: boolean;
  recommendation: string;
};

/**
 * Transparent rule-based pricing & negotiation analysis.
 * Never fabricates market prices or overrides SHG minimum cost.
 */
export function computeNegotiationAnalysis(input: NegotiationCostInput): NegotiationAnalysis {
  const qty = Math.max(1, Math.round(input.quantity));
  const baseCost =
    Math.max(0, Math.round(input.materialPaise)) +
    Math.max(0, Math.round(input.labourPaise)) +
    Math.max(0, Math.round(input.packagingPaise)) +
    Math.max(0, Math.round(input.transportPaise)) +
    Math.max(0, Math.round(input.otherPaise));
  const wastagePct = Math.min(30, Math.max(0, Math.round(input.wastagePct)));
  const wastagePaise = Math.round((baseCost * wastagePct) / 100);
  const totalCostPaise = baseCost + wastagePaise;
  const costPerUnitPaise = Math.round(totalCostPaise / qty);

  const marginPct = Math.min(80, Math.max(0, Math.round(input.marginPct)));
  const shgSuggestedTotalPaise =
    totalCostPaise === 0
      ? 0
      : marginPct === 0
        ? totalCostPaise
        : Math.ceil((totalCostPaise * 100) / (100 - marginPct));

  // Fair negotiation band: at least cost + 10% floor up to SHG target price
  const aiSuggestedMinPaise = Math.ceil((totalCostPaise * 100) / 90);
  const aiSuggestedMaxPaise = Math.max(aiSuggestedMinPaise, shgSuggestedTotalPaise);

  const offer = Math.max(0, Math.round(input.buyerOfferPaise));
  const expectedGrossProfitPaise = offer - totalCostPaise;
  const expectedMarginPct = offer > 0 ? Math.round((expectedGrossProfitPaise / offer) * 100) : 0;
  const belowCost = offer < totalCostPaise;

  let recommendation: string;
  if (belowCost) {
    recommendation =
      `Offer ₹${(offer / 100).toFixed(2)} is below total production cost ₹${(totalCostPaise / 100).toFixed(2)}. ` +
      `Counter between ₹${(aiSuggestedMinPaise / 100).toFixed(2)} and ₹${(aiSuggestedMaxPaise / 100).toFixed(2)}.`;
  } else if (offer < aiSuggestedMinPaise) {
    recommendation =
      `Offer covers cost (margin ${expectedMarginPct}%), but is below the 10% sustainability floor. ` +
      `Suggested counter: ₹${(aiSuggestedMinPaise / 100).toFixed(2)}–₹${(aiSuggestedMaxPaise / 100).toFixed(2)}.`;
  } else {
    recommendation =
      `Offer yields ₹${(expectedGrossProfitPaise / 100).toFixed(2)} gross profit (${expectedMarginPct}% margin). ` +
      `Reasonable to review and accept or fine-tune.`;
  }

  return {
    totalCostPaise,
    wastagePaise,
    costPerUnitPaise,
    shgSuggestedTotalPaise,
    aiSuggestedMinPaise,
    aiSuggestedMaxPaise,
    expectedGrossProfitPaise,
    expectedMarginPct,
    belowCost,
    recommendation,
  };
}

async function maybeEnrichWithAi(
  analysis: NegotiationAnalysis,
  orderTitle: string,
  qty: number,
  buyerOfferPaise: number,
): Promise<{ text: string; provider: "GEMINI" | "SARVAM" | "RULE_BASED" }> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return {
      text: `${analysis.recommendation} [Rule-based fallback: Generative AI key not configured]`,
      provider: "RULE_BASED",
    };
  }
  try {
    const prompt =
      `You are an SHG pricing advisor. Product: "${orderTitle}", Qty: ${qty}. ` +
      `Calculated Total Cost: ₹${(analysis.totalCostPaise / 100).toFixed(2)}, ` +
      `Suggested Range: ₹${(analysis.aiSuggestedMinPaise / 100).toFixed(2)} to ₹${(analysis.aiSuggestedMaxPaise / 100).toFixed(2)}, ` +
      `Current Offer: ₹${(buyerOfferPaise / 100).toFixed(2)}. ` +
      `In 2 short plain sentences, advise the SHG leader and buyer on a fair counteroffer without inventing external market prices.`;
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${process.env.GEMINI_MODEL || "gemini-2.5-flash"}:generateContent?key=${geminiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: AbortSignal.timeout(5000),
      },
    );
    if (res.ok) {
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) return { text, provider: "GEMINI" };
    }
  } catch {
    // Fall back safely to transparent rule-based analysis
  }
  return {
    text: `${analysis.recommendation} [Rule-based fallback]`,
    provider: "RULE_BASED",
  };
}

export async function submitOrderNegotiationOffer(
  input: {
    orderId: string;
    amountPaise: number;
    materialPaise: number;
    labourPaise: number;
    packagingPaise: number;
    transportPaise: number;
    otherPaise: number;
    wastagePct: number;
    marginPct: number;
  },
  actor: AuthUser,
) {
  if (actor.role !== "BUYER" && actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const order = await db.order.findUnique({
    where: { id: input.orderId },
    include: { negotiations: { orderBy: { roundNo: "desc" }, take: 1 } },
  });
  if (!order) throw new Error("NOT_FOUND");
  if (actor.role === "BUYER" && order.buyerId !== actor.buyerId) throw new Error("FORBIDDEN");
  if (actor.role === "LEADER" && order.shgId !== actor.shgId) throw new Error("FORBIDDEN");
  if (["IN_PRODUCTION", "DELIVERY_PENDING", "DELIVERED", "PAYOUT_READY", "CLOSED"].includes(order.status)) {
    throw new Error("BLOCKED:order price is locked in production");
  }

  const analysis = computeNegotiationAnalysis({
    quantity: order.units,
    materialPaise: input.materialPaise,
    labourPaise: input.labourPaise,
    packagingPaise: input.packagingPaise,
    transportPaise: input.transportPaise,
    otherPaise: input.otherPaise,
    wastagePct: input.wastagePct,
    marginPct: input.marginPct,
    buyerOfferPaise: input.amountPaise,
  });

  const ai = await maybeEnrichWithAi(analysis, order.title, order.units, input.amountPaise);
  const nextRound = (order.negotiations[0]?.roundNo ?? 0) + 1;

  const offer = await db.$transaction(async (tx) => {
    if (order.negotiations[0] && order.negotiations[0].status === "PENDING") {
      await tx.negotiationOffer.update({
        where: { id: order.negotiations[0].id },
        data: { status: "COUNTERED" },
      });
    }
    return tx.negotiationOffer.create({
      data: {
        orderId: order.id,
        roundNo: nextRound,
        offeredByRole: actor.role,
        offeredByName: actor.displayName,
        amountPaise: Math.max(0, Math.round(input.amountPaise)),
        materialPaise: Math.max(0, Math.round(input.materialPaise)),
        labourPaise: Math.max(0, Math.round(input.labourPaise)),
        packagingPaise: Math.max(0, Math.round(input.packagingPaise)),
        transportPaise: Math.max(0, Math.round(input.transportPaise)),
        otherPaise: Math.max(0, Math.round(input.otherPaise)),
        wastagePct: Math.max(0, Math.round(input.wastagePct)),
        marginPct: Math.max(0, Math.round(input.marginPct)),
        aiSuggestedMinPaise: analysis.aiSuggestedMinPaise,
        aiSuggestedMaxPaise: analysis.aiSuggestedMaxPaise,
        aiRecommendation: ai.text,
        aiProvider: ai.provider,
        status: "PENDING",
      },
    });
  });

  await audit(actor, "NEGOTIATION_OFFER_SUBMITTED", "order", order.id, {
    roundNo: nextRound,
    amountPaise: offer.amountPaise,
    provider: ai.provider,
  });
  return offer;
}

export async function respondNegotiationOffer(
  input: { offerId: string; decision: "ACCEPT" | "REJECT" },
  actor: AuthUser,
) {
  if (actor.role !== "BUYER" && actor.role !== "LEADER") throw new Error("FORBIDDEN");
  const offer = await db.negotiationOffer.findUnique({
    where: { id: input.offerId },
    include: { order: { include: { quote: true } } },
  });
  if (!offer) throw new Error("NOT_FOUND");
  if (actor.role === "BUYER" && offer.order.buyerId !== actor.buyerId) throw new Error("FORBIDDEN");
  if (actor.role === "LEADER" && offer.order.shgId !== actor.shgId) throw new Error("FORBIDDEN");
  if (offer.status !== "PENDING") throw new Error("ALREADY_DECIDED");

  // Cannot accept one's own offer without the counterparty's consent
  if (input.decision === "ACCEPT" && offer.offeredByRole === actor.role) {
    throw new Error("COUNTERPARTY_APPROVAL_REQUIRED");
  }

  const totalCost =
    offer.materialPaise +
    offer.labourPaise +
    offer.packagingPaise +
    offer.transportPaise +
    offer.otherPaise;
  if (input.decision === "ACCEPT" && offer.amountPaise < totalCost) {
    throw new Error("BLOCKED:cannot accept offer below production cost");
  }

  await db.$transaction(async (tx) => {
    await tx.negotiationOffer.update({
      where: { id: offer.id },
      data: { status: input.decision === "ACCEPT" ? "ACCEPTED" : "REJECTED" },
    });
    if (input.decision === "ACCEPT") {
      const feePaise = Math.round((offer.amountPaise * offer.order.feePct) / 100);
      const totalPaise = offer.amountPaise + feePaise;
      await tx.order.update({
        where: { id: offer.orderId },
        data: {
          pricePaise: offer.amountPaise,
          feePaise,
          totalPaise,
          transportPaise: offer.transportPaise,
          marginPct: offer.marginPct,
        },
      });
      if (offer.order.quote) {
        await tx.quote.update({
          where: { id: offer.order.quote.id },
          data: {
            materialPaise: offer.materialPaise,
            labourPaise: offer.labourPaise,
            transportPaise: offer.transportPaise,
            marginPct: offer.marginPct,
            marginPaise: Math.max(0, offer.amountPaise - totalCost),
            pricePaise: offer.amountPaise,
            feePaise,
            totalPaise,
            formula: `Negotiated Round ${offer.roundNo}: ₹${(offer.amountPaise / 100).toFixed(2)} + ${offer.order.feePct}% fee`,
          },
        });
      }
    }
  });

  await audit(actor, `NEGOTIATION_OFFER_${input.decision}`, "order", offer.orderId, {
    offerId: offer.id,
    amountPaise: offer.amountPaise,
  });
}
