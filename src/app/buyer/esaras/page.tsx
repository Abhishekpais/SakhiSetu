import { BuyerEsarasClient } from "@/components/BuyerEsarasClient";
import { requireRole } from "@/lib/auth";
import { listEsarasCatalog } from "@/lib/esaras/store";

export default async function BuyerEsarasPage() {
  const user = await requireRole("BUYER");
  const items = await listEsarasCatalog({ verifiedOnly: true });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">
          eSaras (Saras Aajeevika) · ONDC Catalog
        </h1>
        <p className="text-sm text-muted">
          Discover eSaras-verified SHG products across India and place bulk ONDC Retail v1.2 orders.
        </p>
      </div>

      <BuyerEsarasClient initialItems={items} buyerOrg={user.displayName} />
    </div>
  );
}
