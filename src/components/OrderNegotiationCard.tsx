import {
  respondNegotiationOfferAction,
  submitNegotiationOfferAction,
} from "@/app/actions/order-workflow";
import { Badge, Card, inputClass } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { formatRupees } from "@/lib/money";

export type NegotiationOfferRow = {
  id: string;
  roundNo: number;
  offeredByRole: string;
  offeredByName: string;
  amountPaise: number;
  materialPaise: number;
  labourPaise: number;
  packagingPaise: number;
  transportPaise: number;
  otherPaise: number;
  wastagePct: number;
  marginPct: number;
  aiSuggestedMinPaise: number;
  aiSuggestedMaxPaise: number;
  aiRecommendation: string;
  aiProvider: string;
  status: string;
  createdAt: Date;
};

export function OrderNegotiationCard({
  orderId,
  orderStatus,
  viewerRole,
  currentPricePaise,
  defaultMaterialPaise,
  defaultLabourPaise,
  defaultTransportPaise,
  offers,
}: {
  orderId: string;
  orderStatus: string;
  viewerRole: "LEADER" | "BUYER";
  currentPricePaise: number;
  defaultMaterialPaise: number;
  defaultLabourPaise: number;
  defaultTransportPaise: number;
  offers: NegotiationOfferRow[];
}) {
  const isLocked = ["IN_PRODUCTION", "DELIVERY_PENDING", "DELIVERED", "PAYOUT_READY", "CLOSED"].includes(
    orderStatus,
  );

  return (
    <Card
      title="Pricing &amp; AI-Assisted Negotiation"
      subtitle="Transparent cost calculation, AI suggested price range, and offer history (both parties must consent)"
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-surface-low/60 p-3 text-xs">
          <span>
            Current Agreed Group Price:{" "}
            <strong className="font-display text-sm text-teal">{formatRupees(currentPricePaise)}</strong>
          </span>
          <Badge tone={isLocked ? "success" : "info"}>
            {isLocked ? "Price Locked for Production" : "Open for Negotiation"}
          </Badge>
        </div>

        {offers.length > 0 ? (
          <div className="space-y-2.5">
            {offers.map((offer) => {
              const totalCost =
                offer.materialPaise +
                offer.labourPaise +
                offer.packagingPaise +
                offer.transportPaise +
                offer.otherPaise;
              const expProfit = offer.amountPaise - totalCost;
              const canRespond = offer.status === "PENDING" && offer.offeredByRole !== viewerRole && !isLocked;

              return (
                <div key={offer.id} className="rounded-[10px] border border-line bg-white p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-bold text-ink">
                      Round {offer.roundNo} · {offer.offeredByRole} ({offer.offeredByName}) offered{" "}
                      <span className="text-teal">{formatRupees(offer.amountPaise)}</span>
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Badge tone="neutral">{offer.aiProvider}</Badge>
                      <Badge
                        tone={
                          offer.status === "ACCEPTED"
                            ? "success"
                            : offer.status === "REJECTED"
                              ? "danger"
                              : "gold"
                        }
                      >
                        {offer.status}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-muted">
                    Cost: {formatRupees(totalCost)} · Expected Gross Profit:{" "}
                    <strong className={expProfit >= 0 ? "text-success" : "text-danger"}>
                      {formatRupees(expProfit)}
                    </strong>{" "}
                    · AI Range: {formatRupees(offer.aiSuggestedMinPaise)} –{" "}
                    {formatRupees(offer.aiSuggestedMaxPaise)} · {formatDateIN(offer.createdAt)}
                  </p>
                  <p className="mt-1.5 rounded bg-[#eef5f3]/70 p-2 text-ink">{offer.aiRecommendation}</p>

                  {canRespond ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      <form action={respondNegotiationOfferAction}>
                        <input type="hidden" name="orderId" value={orderId} />
                        <input type="hidden" name="offerId" value={offer.id} />
                        <input type="hidden" name="decision" value="ACCEPT" />
                        <button
                          type="submit"
                          className="min-h-[36px] rounded-[8px] border border-success bg-success px-3 text-xs font-bold text-white"
                        >
                          ✔ Accept Offer
                        </button>
                      </form>
                      <form action={respondNegotiationOfferAction}>
                        <input type="hidden" name="orderId" value={orderId} />
                        <input type="hidden" name="offerId" value={offer.id} />
                        <input type="hidden" name="decision" value="REJECT" />
                        <button
                          type="submit"
                          className="min-h-[36px] rounded-[8px] border border-danger bg-white px-3 text-xs font-bold text-danger"
                        >
                          ✕ Reject
                        </button>
                      </form>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-xs text-muted">No price counteroffers submitted yet.</p>
        )}

        {!isLocked ? (
          <form action={submitNegotiationOfferAction} className="space-y-2.5 rounded-[10px] border border-line bg-surface-low/50 p-3">
            <input type="hidden" name="orderId" value={orderId} />
            <p className="text-xs font-bold text-ink">
              Submit Offer / Counteroffer (AI will evaluate against costs)
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Offer Price (₹) *</label>
                <input
                  name="amount"
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  defaultValue={(currentPricePaise / 100).toFixed(2)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Raw Material (₹)</label>
                <input
                  name="material"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={(defaultMaterialPaise / 100).toFixed(2)}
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
                  defaultValue={(defaultLabourPaise / 100).toFixed(2)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Packaging (₹)</label>
                <input name="packaging" type="number" min="0" step="0.01" defaultValue="500" className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Transport (₹)</label>
                <input
                  name="transport"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={(defaultTransportPaise / 100).toFixed(2)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Other Costs (₹)</label>
                <input name="other" type="number" min="0" step="0.01" defaultValue="0" className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Wastage (%)</label>
                <input name="wastagePct" type="number" min="0" max="30" defaultValue="0" className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-muted">Target Margin (%)</label>
                <input name="marginPct" type="number" min="0" max="80" defaultValue="20" className={inputClass} />
              </div>
            </div>
            <button
              type="submit"
              className="min-h-[40px] rounded-[8px] border border-teal bg-teal px-4 text-xs font-bold text-white hover:bg-teal-dark"
            >
              Analyse &amp; Submit Offer
            </button>
          </form>
        ) : null}
      </div>
    </Card>
  );
}
