import Link from "next/link";
import { buyerReviewSampleAction, submitBuyerRequirementAction } from "@/app/actions/samples";
import { FlashNote } from "@/components/FlashNote";
import { SampleWorkflowProgress } from "@/components/SampleWorkflowProgress";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

export default async function BuyerSamplesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [user, locale, sp] = await Promise.all([
    requireRole("BUYER"),
    getLocale(),
    searchParams,
  ]);

  const [shgs, proposals] = await Promise.all([
    db.shg.findMany({
      select: { id: true, name: true, code: true, village: true },
      orderBy: { name: "asc" },
    }),
    db.sampleProposal.findMany({
      where: user.buyerId ? { buyerId: user.buyerId } : { createdByUserId: user.id },
      include: {
        shg: { select: { name: true, code: true } },
        logs: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: { updatedAt: "desc" },
    }),
  ]);

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">
          Product Requirements &amp; Sample Approvals
        </h1>
        <p className="text-sm text-muted">
          Submit custom product requirements, review SHG-voted samples, and approve before bulk production.
        </p>
      </div>

      <Card
        title="Step 1: Submit a Product Requirement"
        subtitle="SHG members will review and vote democratically before preparing your sample"
      >
        <form action={submitBuyerRequirementAction} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Select SHG *</label>
            <select name="shgId" required className={inputClass}>
              {shgs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code} · {s.village})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Product Title *</label>
            <input
              name="title"
              required
              placeholder="e.g. Organic Cotton Conference Tote Bags"
              className={inputClass}
            />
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
            <label className="mb-1 block text-xs font-semibold text-muted">Bulk Quantity *</label>
            <input name="quantity" type="number" min="1" defaultValue="100" required className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Unit Label</label>
            <input name="unitLabel" defaultValue="pieces" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Target Budget (₹/unit)</label>
            <input name="budget" type="number" min="1" step="0.01" defaultValue="250" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Expected Delivery Date</label>
            <input name="targetDeliveryAt" type="date" className={inputClass} />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-muted">Quality Expectations</label>
            <input
              name="qualityExpectation"
              placeholder="e.g. Double-stitched handles, 220 GSM unbleached cotton, screen-printed logo"
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-muted">Product Details &amp; Notes *</label>
            <textarea
              name="description"
              required
              rows={2}
              placeholder="Describe dimensions, packaging, colour, and usage..."
              className={inputClass}
            />
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-5 text-sm font-bold text-white hover:bg-teal-dark"
            >
              Submit Product Requirement
            </button>
          </div>
        </form>
      </Card>

      <Card title={`My Sample Requests (${proposals.length})`}>
        {proposals.length === 0 ? (
          <EmptyState title="No product requirements submitted yet" />
        ) : (
          <div className="space-y-4">
            {proposals.map((p) => {
              let photos: string[] = [];
              try {
                photos = JSON.parse(p.samplePhotos || "[]") as string[];
              } catch {
                photos = [];
              }
              const awaitingBuyer =
                p.workflowStatus === "SAMPLE_SUBMITTED_TO_BUYER" ||
                p.workflowStatus === "BUYER_REVIEW_PENDING";

              return (
                <div key={p.id} className="space-y-3 rounded-[12px] border border-line bg-white p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-lg font-bold text-ink">
                        {p.title}{" "}
                        <span className="font-mono text-xs font-normal text-muted">
                          ({p.code} · Round {p.roundNumber})
                        </span>
                      </p>
                      <p className="text-xs text-muted">
                        SHG: {p.shg.name} ({p.shg.code}) · {p.quantity} {p.unitLabel} · Budget{" "}
                        {formatRupees(p.budgetPaise)}/unit
                        {p.targetDeliveryAt ? ` · Due ${formatDateIN(p.targetDeliveryAt)}` : ""}
                      </p>
                    </div>
                    {p.orderId ? (
                      <Link
                        href={`/buyer/orders/${p.orderId}`}
                        className="rounded-[8px] bg-success px-3 py-1.5 text-xs font-bold text-white"
                      >
                        View Bulk Order →
                      </Link>
                    ) : null}
                  </div>

                  <SampleWorkflowProgress status={p.workflowStatus} />

                  <p className="text-sm text-ink">{p.description}</p>
                  {p.proposedPricePaise > 0 ? (
                    <div className="rounded-[8px] border border-line bg-surface-low/60 p-3 text-xs text-ink">
                      <p className="font-bold text-teal">
                        SHG Sample Proposal: {formatRupees(p.proposedPricePaise)}/{p.unitLabel}
                        {p.sampleCostPaise > 0 ? ` · Sample Cost ${formatRupees(p.sampleCostPaise)}` : ""}
                        {p.productionTimeline ? ` · Timeline: ${p.productionTimeline}` : ""}
                      </p>
                      {p.materialDetails ? <p className="mt-1">Materials: {p.materialDetails}</p> : null}
                      {p.dimensions ? <p>Dimensions: {p.dimensions}</p> : null}
                      {p.sampleSpecs ? <p>Sample Specs: {p.sampleSpecs}</p> : null}
                    </div>
                  ) : null}

                  {photos.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {photos.map((src, idx) => (
                        <img
                          key={idx}
                          src={src}
                          alt={`Sample ${p.code} photo ${idx + 1}`}
                          className="h-24 w-24 rounded-[8px] border border-line object-cover"
                        />
                      ))}
                    </div>
                  ) : null}

                  {awaitingBuyer ? (
                    <div className="space-y-3 rounded-[10px] border-2 border-teal bg-[#eef5f3]/60 p-3.5">
                      <p className="font-display text-sm font-bold text-teal">
                        Step 6: Buyer Sample Review
                      </p>
                      <form action={buyerReviewSampleAction} className="space-y-2.5">
                        <input type="hidden" name="proposalId" value={p.id} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-muted">
                              Decision *
                            </label>
                            <select name="decision" className={inputClass}>
                              <option value="APPROVE">✔ Approve Sample (Proceed to Final SHG Vote)</option>
                              <option value="MODIFY">✎ Request Modifications</option>
                              <option value="REJECT">✕ Reject Sample</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-semibold text-muted">
                              Suggested Price (₹/unit, optional)
                            </label>
                            <input
                              name="suggestedPrice"
                              type="number"
                              min="1"
                              step="0.01"
                              placeholder={(p.proposedPricePaise / 100).toFixed(2)}
                              className={inputClass}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="mb-1 block text-xs font-semibold text-muted">
                            Feedback / Modification Notes *
                          </label>
                          <textarea
                            name="feedback"
                            required
                            rows={2}
                            placeholder="Share feedback on stitching, material, dimensions, or pricing..."
                            className={inputClass}
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs font-semibold text-ink">
                          <input type="checkbox" name="needsSecondVote" value="1" defaultChecked />
                          Requires SHG re-voting if modifications affect design, cost, or timeline
                        </label>
                        <button
                          type="submit"
                          className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-5 text-sm font-bold text-white hover:bg-teal-dark"
                        >
                          Submit Sample Review
                        </button>
                      </form>
                    </div>
                  ) : null}

                  {p.buyerFeedback ? (
                    <div className="rounded-[8px] border border-line bg-gold-soft/40 p-2.5 text-xs text-ink">
                      <span className="font-bold">Your Feedback:</span> {p.buyerFeedback}
                      {p.buyerSuggestedPricePaise ? (
                        <span className="ml-2 font-semibold text-teal">
                          (Suggested Price: {formatRupees(p.buyerSuggestedPricePaise)}/{p.unitLabel})
                        </span>
                      ) : null}
                    </div>
                  ) : null}

                  {p.logs.length > 0 ? (
                    <div className="border-t border-line pt-2 text-[11px] text-muted">
                      <span className="font-semibold text-ink">Latest:</span> {p.logs[0]?.action} —{" "}
                      {p.logs[0]?.note} ({formatDateIN(p.logs[0]!.createdAt)})
                    </div>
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
