import { FlashNote } from "@/components/FlashNote";
import { Card } from "@/components/ui";
import { createOrderAction } from "@/app/actions/buyer";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { getPolicy } from "@/lib/policy";
import { requireRole } from "@/lib/auth";
import { OrderWizard } from "./OrderWizard";

export default async function BuyerNewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; shgId?: string }>;
}) {
  await requireRole("BUYER");
  const locale = await getLocale();
  const sp = await searchParams;
  const policy = await getPolicy();

  const groups = await db.shg.findMany({
    select: { id: true, name: true, village: true },
    orderBy: { name: "asc" },
  });
  const chosen = groups.find((group) => group.id === sp.shgId) ?? groups[0];

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "buyer.new.title")}</h1>
      {groups.length === 0 ? (
        <Card>
          <p className="text-muted">{t(locale, "buyer.groups.noOrders")}</p>
        </Card>
      ) : (
        <Card>
          <OrderWizard
            action={createOrderAction}
            feePct={policy.feePct}
            groups={groups}
            defaultShgId={chosen?.id ?? ""}
            labels={{
              steps: [
                t(locale, "buyer.new.step1"),
                t(locale, "buyer.new.step2"),
                t(locale, "buyer.new.step3"),
                t(locale, "buyer.new.step4"),
              ],
              title: t(locale, "buyer.new.titleField"),
              category: t(locale, "buyer.new.category"),
              units: t(locale, "buyer.new.units"),
              unitLabel: t(locale, "buyer.new.unitLabel"),
              dueDate: t(locale, "buyer.new.dueDate"),
              group: t(locale, "buyer.groups.title"),
              material: t(locale, "buyer.new.material"),
              labour: t(locale, "buyer.new.labour"),
              transport: t(locale, "bill.transport"),
              margin: t(locale, "buyer.new.margin"),
              next: t(locale, "common.next"),
              back: t(locale, "common.back"),
              submit: t(locale, "buyer.new.create"),
              review: t(locale, "buyer.new.step4"),
              price: t(locale, "buyer.quote.price"),
              fee: t(locale, "buyer.quote.fee", { pct: policy.feePct }),
              total: t(locale, "buyer.quote.total"),
              formula: t(locale, "buyer.quote.formula"),
              noFee: t(locale, "buyer.quote.noFee"),
              categories: {
                GARMENTS: t(locale, "category.GARMENTS"),
                FOOD: t(locale, "category.FOOD"),
                HANDICRAFTS: t(locale, "category.HANDICRAFTS"),
              },
            }}
          />
        </Card>
      )}
    </div>
  );
}
