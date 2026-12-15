import Link from "next/link";
import { submitBulkEnquiryAction } from "@/app/actions/buyer";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

export default async function BuyerMarketplacePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; ok?: string; err?: string }>;
}) {
  const [user, locale, sp] = await Promise.all([
    requireRole("BUYER"),
    getLocale(),
    searchParams,
  ]);

  const q = (sp.q ?? "").trim().toLowerCase();
  const category = (sp.category ?? "").trim().toUpperCase();

  const [products, myEnquiries] = await Promise.all([
    db.product.findMany({
      where: {
        active: true,
        ...(category ? { category } : {}),
      },
      include: { shg: { select: { id: true, name: true, code: true, village: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.bulkEnquiry.findMany({
      where: user.buyerId ? { buyerId: user.buyerId } : { buyerName: user.displayName },
      include: { shg: { select: { name: true, code: true } } },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  const filtered = products.filter((p) => {
    if (!q) return true;
    const hay = `${p.name} ${p.description} ${p.materialSpec} ${p.shg.name} ${p.shg.village}`.toLowerCase();
    return hay.includes(q);
  });

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">SHG Product Marketplace</h1>
          <p className="text-sm text-muted">
            Discover authentic women-SHG products, compare transparent pricing, and submit bulk enquiries.
          </p>
        </div>
        <Link
          href="/buyer/new"
          className="inline-flex min-h-[44px] items-center rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark"
        >
          + Place Custom Bulk Order
        </Link>
      </div>

      <form action="/buyer/marketplace" className="flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder="Search products, materials, SHG, village..."
          className={`${inputClass} max-w-sm`}
        />
        <select name="category" defaultValue={category} className={`${inputClass} max-w-[200px]`}>
          <option value="">All categories</option>
          <option value="GARMENTS">Garments &amp; Handloom</option>
          <option value="FOOD">Food &amp; Spices</option>
          <option value="HANDICRAFTS">Handicrafts</option>
        </select>
        <button
          type="submit"
          className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white"
        >
          Search
        </button>
      </form>

      {filtered.length === 0 ? (
        <EmptyState title="No matching SHG products found" hint="Try clearing filters or browse SHG groups." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((product) => (
            <Card
              key={product.id}
              title={product.name}
              subtitle={`${product.shg.name} (${product.shg.code}) · ${product.shg.village}`}
            >
              <div className="flex gap-3">
                {product.imageUrl ? (
                  <img
                    src={product.imageUrl}
                    alt={product.name}
                    className="h-24 w-24 shrink-0 rounded-[8px] border border-line object-cover"
                  />
                ) : null}
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-1.5">
                    <Badge tone="info">{product.category}</Badge>
                    <Badge tone="success">Stock: {product.stockQty} {product.unitLabel}</Badge>
                  </div>
                  <p className="text-sm text-ink">{product.description}</p>
                  {product.materialSpec ? (
                    <p className="text-xs text-muted">Material: {product.materialSpec}</p>
                  ) : null}
                  <p className="font-display text-lg font-bold text-teal">
                    {formatRupees(product.pricePaise)} / {product.unitLabel}{" "}
                    <span className="text-xs font-normal text-muted">(MOQ {product.moq})</span>
                  </p>
                </div>
              </div>

              <form action={submitBulkEnquiryAction} className="mt-3 grid gap-2 rounded-[8px] border border-line bg-surface-low/60 p-3 sm:grid-cols-3">
                <input type="hidden" name="shgId" value={product.shgId} />
                <input type="hidden" name="productId" value={product.id} />
                <input type="hidden" name="title" value={`Bulk Enquiry: ${product.name}`} />
                <input
                  name="quantity"
                  type="number"
                  min={product.moq}
                  defaultValue={product.moq}
                  required
                  placeholder="Qty"
                  className={inputClass}
                />
                <input
                  name="targetPrice"
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder={`Target ₹/${product.unitLabel}`}
                  className={inputClass}
                />
                <button
                  type="submit"
                  className="min-h-[40px] rounded-[8px] border border-teal bg-teal px-3 text-xs font-bold text-white hover:bg-teal-dark"
                >
                  Request Bulk Quote
                </button>
                <input
                  name="notes"
                  placeholder="Delivery city / customization notes (optional)"
                  className={`${inputClass} sm:col-span-3`}
                />
              </form>
            </Card>
          ))}
        </div>
      )}

      {myEnquiries.length > 0 ? (
        <Card title="My Bulk Enquiries &amp; Quote Requests">
          <ul className="divide-y divide-line">
            {myEnquiries.map((enq) => (
              <li key={enq.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="font-semibold text-ink">
                    {enq.title} · {enq.quantity} units
                  </p>
                  <p className="text-xs text-muted">
                    SHG: {enq.shg.name} ({enq.shg.code})
                    {enq.notes ? ` · ${enq.notes}` : ""}
                  </p>
                </div>
                <Badge tone={enq.status === "NEW" ? "gold" : enq.status === "QUOTED" ? "info" : "success"}>
                  {enq.status}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
