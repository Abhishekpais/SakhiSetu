import { toggleProductActiveAction } from "@/app/actions/leader";
import { FlashNote } from "@/components/FlashNote";
import { SmartPricingForm } from "@/components/SmartPricingForm";
import { Badge, Card, EmptyState } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";

export default async function LeaderProductsPage({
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

  const [shg, products] = await Promise.all([
    db.shg.findUnique({
      where: { id: user.shgId },
      select: { name: true, code: true, village: true },
    }),
    db.product.findMany({
      where: { shgId: user.shgId },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const activeProducts = products.filter((p) => p.active);
  const whatsappText = encodeURIComponent(
    `*${shg?.name ?? "SakhiSetu SHG"} (${shg?.village ?? ""}) — Digital Product Catalogue*\n\n` +
      activeProducts
        .map(
          (p, i) =>
            `${i + 1}. *${p.name}* (${p.category})\n` +
            `   Price: ${formatRupees(p.pricePaise)}/${p.unitLabel} | MOQ: ${p.moq} | Stock: ${p.stockQty}`,
        )
        .join("\n\n") +
      `\n\nReply to place a bulk enquiry via SakhiSetu!`,
  );
  const whatsappHref = `https://wa.me/?text=${whatsappText}`;

  return (
    <div className="space-y-5">
      <FlashNote locale={locale} searchParams={sp} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink">
            Products, Inventory &amp; Smart Pricing
          </h1>
          <p className="text-sm text-muted">
            Manage SHG product catalogue, calculate transparent selling prices, and share via WhatsApp.
          </p>
        </div>
        {activeProducts.length > 0 ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-[8px] border border-success bg-success px-4 text-sm font-bold text-white hover:opacity-90"
          >
            Share Catalogue on WhatsApp
          </a>
        ) : null}
      </div>

      <Card
        title="Add Product &amp; Calculate Smart Price"
        subtitle="Includes raw material, labour, packaging, transport, overhead &amp; profit margin"
      >
        <SmartPricingForm />
      </Card>

      <Card
        title={`SHG Product Catalogue (${products.length})`}
        subtitle="Active products appear automatically in the Buyer Marketplace"
      >
        {products.length === 0 ? (
          <EmptyState title="No products added yet" hint="Use the form above to add your first SHG product." />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {products.map((product) => {
              const costPaise =
                product.materialPaise +
                product.labourPaise +
                product.packagingPaise +
                product.transportPaise +
                product.overheadPaise;
              const profitPaise = Math.max(0, product.pricePaise - costPaise);
              return (
                <div
                  key={product.id}
                  className="flex flex-col justify-between rounded-[12px] border border-line bg-white p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {product.imageUrl ? (
                          <img
                            src={product.imageUrl}
                            alt={product.name}
                            className="h-16 w-16 shrink-0 rounded-[8px] border border-line object-cover"
                          />
                        ) : null}
                        <div>
                          <p className="font-display text-base font-bold text-ink">{product.name}</p>
                          <p className="text-xs text-muted">
                            {product.category} · MOQ {product.moq} {product.unitLabel}
                          </p>
                        </div>
                      </div>
                      <Badge tone={product.active ? "success" : "neutral"}>
                        {product.active ? "Listed" : "Hidden"}
                      </Badge>
                    </div>

                    <p className="mt-2 text-sm text-ink">{product.description}</p>
                    {product.materialSpec ? (
                      <p className="mt-1 text-xs text-muted">
                        <span className="font-semibold">Material:</span> {product.materialSpec}
                      </p>
                    ) : null}
                    {product.rawMaterials ? (
                      <p className="mt-0.5 text-xs text-muted">
                        <span className="font-semibold">Inputs:</span> {product.rawMaterials}
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                    <div className="text-xs">
                      <span className="font-display text-base font-bold text-teal">
                        {formatRupees(product.pricePaise)}/{product.unitLabel}
                      </span>
                      <span className="ml-2 text-muted">
                        Stock: <strong className="text-ink">{product.stockQty}</strong> · Est. Profit{" "}
                        <strong className="text-teal">{formatRupees(profitPaise)}</strong> ({product.marginPct}%)
                      </span>
                    </div>
                    <form action={toggleProductActiveAction}>
                      <input type="hidden" name="productId" value={product.id} />
                      <button
                        type="submit"
                        className="rounded-[8px] border border-line bg-surface-low px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-variant"
                      >
                        {product.active ? "Hide" : "Show"}
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
