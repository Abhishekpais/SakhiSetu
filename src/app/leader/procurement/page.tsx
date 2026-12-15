import { createProcurementAction, updateProcurementStatusAction } from "@/app/actions/leader";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, Money, Stat, Table, inputClass } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

const STATUS_TONE: Record<string, "warning" | "info" | "gold" | "success"> = {
  NEEDED: "warning",
  POOLED: "info",
  ORDERED: "gold",
  RECEIVED: "success",
};

export default async function LeaderProcurementPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const [user, locale, sp] = await Promise.all([
    requireRole("LEADER"),
    getLocale(),
    searchParams,
  ]);
  if (!user.shgId) throw new Error("no SHG");

  const [requests, orders] = await Promise.all([
    db.rawMaterialRequest.findMany({
      where: { shgId: user.shgId },
      include: { order: { select: { code: true, title: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.order.findMany({
      where: { shgId: user.shgId, status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      select: { id: true, code: true, title: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const pooledCount = requests.filter((r) => r.status === "POOLED").length;
  const openEstimatePaise = requests
    .filter((r) => r.status !== "RECEIVED")
    .reduce((sum, r) => sum + r.quantity * r.estimatedUnitPaise, 0);

  // Combine identical material requirements across open requests for bulk purchasing
  const bulkMap = new Map<string, { materialName: string; unit: string; totalQty: number; count: number }>();
  for (const r of requests) {
    if (r.status === "RECEIVED") continue;
    const key = `${r.materialName.trim().toLowerCase()}__${r.unit.trim().toLowerCase()}`;
    const existing = bulkMap.get(key);
    if (existing) {
      existing.totalQty += r.quantity;
      existing.count += 1;
    } else {
      bulkMap.set(key, {
        materialName: r.materialName,
        unit: r.unit,
        totalQty: r.quantity,
        count: 1,
      });
    }
  }
  const bulkSummary = Array.from(bulkMap.values());

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">Raw Material Procurement</h1>
        <p className="text-sm text-muted">
          Combine raw material requirements across orders for collective bulk purchasing and lower costs.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total Requests" value={requests.length} />
        <Stat label="Pooled for Bulk Buy" value={pooledCount} />
        <Stat label="Open Procurement Est." value={<Money paise={openEstimatePaise} />} />
        <Stat label="Combined Materials" value={bulkSummary.length} />
      </div>

      <Card title="Add Raw Material Requirement">
        <form action={createProcurementAction} className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Material Name *</label>
            <input name="materialName" required placeholder="e.g. Organic Cotton Yarn" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Quantity *</label>
            <input name="quantity" type="number" min="1" defaultValue="50" required className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Unit</label>
            <input name="unit" defaultValue="kg" placeholder="kg / metres / boxes" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Est. Unit Cost (₹)</label>
            <input name="estimatedUnit" type="number" min="0" step="0.01" defaultValue="100" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Supplier Name</label>
            <input name="supplierName" placeholder="e.g. Hassan Weavers Co-op" className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Supplier Phone</label>
            <input name="supplierPhone" placeholder="+91..." className={inputClass} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-muted">Link to Order (Optional)</label>
            <select name="orderId" className={inputClass}>
              <option value="">Group Stock / General</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.code} — {o.title}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold text-muted">Notes / Bulk Discount Target</label>
            <input name="notes" placeholder="e.g. Pool with next order for 10% supplier discount" className={inputClass} />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-5 text-sm font-bold text-white hover:bg-teal-dark"
            >
              + Add Material Requirement
            </button>
          </div>
        </form>
      </Card>

      {bulkSummary.length > 0 ? (
        <Card
          title="Combined Bulk Purchasing Summary"
          subtitle="Open requirements grouped by material for collective negotiation"
        >
          <Table columns={["Material", "Combined Quantity", "Requests Pooled"]}>
            {bulkSummary.map((row) => (
              <tr key={`${row.materialName}-${row.unit}`} className="border-b border-line last:border-0">
                <td className="px-3 py-2 font-semibold text-ink">{row.materialName}</td>
                <td className="px-3 py-2 font-bold tabular-nums text-teal">
                  {row.totalQty} {row.unit}
                </td>
                <td className="px-3 py-2 text-sm tabular-nums text-muted">{row.count}</td>
              </tr>
            ))}
          </Table>
        </Card>
      ) : null}

      <Card title="Procurement Tracker">
        {requests.length === 0 ? (
          <EmptyState title="No raw material requests yet" />
        ) : (
          <div className="space-y-3">
            {requests.map((req) => (
              <div key={req.id} className="rounded-[10px] border border-line bg-white p-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display font-bold text-ink">
                      {req.materialName} · {req.quantity} {req.unit}
                    </p>
                    <p className="text-xs text-muted">
                      Est. Total: {formatRupees(req.quantity * req.estimatedUnitPaise)} (
                      {formatRupees(req.estimatedUnitPaise)}/{req.unit})
                      {req.supplierName ? ` · Supplier: ${req.supplierName}` : ""}
                      {req.supplierPhone ? ` (${req.supplierPhone})` : ""}
                      {req.order ? ` · Order ${req.order.code}` : ""}
                    </p>
                    {req.notes ? <p className="mt-1 text-xs text-ink">{req.notes}</p> : null}
                    <p className="mt-0.5 text-[11px] text-muted">Added {formatDateIN(req.createdAt)}</p>
                  </div>
                  <Badge tone={STATUS_TONE[req.status] ?? "neutral"}>{req.status}</Badge>
                </div>

                {req.status !== "RECEIVED" ? (
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-line/60 pt-2.5">
                    {req.status === "NEEDED" ? (
                      <form action={updateProcurementStatusAction}>
                        <input type="hidden" name="requestId" value={req.id} />
                        <input type="hidden" name="status" value="POOLED" />
                        <button
                          type="submit"
                          className="rounded-[8px] border border-teal px-3 py-1 text-xs font-semibold text-teal hover:bg-[#eef5f3]"
                        >
                          Pool for Bulk Order
                        </button>
                      </form>
                    ) : null}
                    {req.status === "NEEDED" || req.status === "POOLED" ? (
                      <form action={updateProcurementStatusAction}>
                        <input type="hidden" name="requestId" value={req.id} />
                        <input type="hidden" name="status" value="ORDERED" />
                        <button
                          type="submit"
                          className="rounded-[8px] border border-gold bg-gold-soft px-3 py-1 text-xs font-semibold text-ink"
                        >
                          Mark Ordered
                        </button>
                      </form>
                    ) : null}
                    <form action={updateProcurementStatusAction} className="inline-flex items-center gap-2">
                      <input type="hidden" name="requestId" value={req.id} />
                      <input type="hidden" name="status" value="RECEIVED" />
                      <input type="hidden" name="logExpense" value="1" />
                      <button
                        type="submit"
                        className="rounded-[8px] border border-success bg-success px-3 py-1 text-xs font-semibold text-white"
                      >
                        Mark Received &amp; Log Expense
                      </button>
                    </form>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
