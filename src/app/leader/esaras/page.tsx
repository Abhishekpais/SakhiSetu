import { LeaderEsarasClient, type VerifiedBatch } from "@/components/LeaderEsarasClient";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { listEsarasCatalog, listOndcOrders } from "@/lib/esaras/store";

export default async function LeaderEsarasPage() {
  const user = await requireRole("LEADER");
  if (!user.shgId) throw new Error("no SHG");

  const [shg, orders, catalog, ondcOrders] = await Promise.all([
    db.shg.findUnique({ where: { id: user.shgId }, select: { name: true, village: true, code: true } }),
    db.order.findMany({
      where: { shgId: user.shgId, status: { in: ["IN_PRODUCTION", "DELIVERY_PENDING", "DELIVERED", "CLOSED"] } },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
    listEsarasCatalog(),
    listOndcOrders(),
  ]);

  const batches: VerifiedBatch[] = orders.map((order) => ({
    batchCode: order.code,
    title: order.title,
    category:
      order.category === "FOOD"
        ? "Food/Spices"
        : order.category === "HANDICRAFTS"
          ? "Handicrafts"
          : "Garments/Handloom",
    unitPrice: Math.max(100, Math.round(order.pricePaise / Math.max(1, order.units) / 100)),
    moq: Math.min(20, Math.max(5, Math.floor(order.units / 10))),
    availableQty: order.units,
    shgName: shg?.name ?? "Shakti Mahila Sangha",
    providerId: `SHG-${shg?.code ?? "KA-0412"}`,
    district: shg?.village ?? "Hassan",
    state: "Karnataka",
    qualityPassed: true,
    packagingVerified: true,
  }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">eSaras / ONDC Channel</h1>
        <p className="text-sm text-muted">
          Publish verified SHG production batches to Saras Aajeevika (ONDC Retail v1.2) and manage incoming orders.
        </p>
      </div>

      <LeaderEsarasClient
        batches={batches}
        initialCatalog={catalog}
        initialOrders={ondcOrders}
      />
    </div>
  );
}
