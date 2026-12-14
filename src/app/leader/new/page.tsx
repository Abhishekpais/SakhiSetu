import Link from "next/link";
import { FlashNote } from "@/components/FlashNote";
import { Card } from "@/components/ui";
import { createLeaderOrderAction } from "@/app/actions/leader";
import { OrderWizard } from "@/app/buyer/new/OrderWizard";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { getPolicy } from "@/lib/policy";

export default async function LeaderNewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  const policy = await getPolicy();

  const buyers = await db.buyer.findMany({
    select: { id: true, org: true, contact: true },
    orderBy: { org: "asc" },
  });

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "buyer.new.title")}</h1>
        <Link href="/leader/orders" className="text-sm font-semibold text-teal underline">
          ← {t(locale, "nav.leader.orders")}
        </Link>
      </div>
      {buyers.length === 0 ? (
        <Card>
          <p className="text-muted">No buyer accounts registered yet.</p>
        </Card>
      ) : (
        <Card>
          <OrderWizard
            action={createLeaderOrderAction}
            feePct={policy.feePct}
            selectFieldName="buyerId"
            showLocationFilter={false}
            groups={buyers.map((b) => ({ id: b.id, name: b.org, village: b.contact }))}
            defaultShgId={buyers[0]?.id ?? ""}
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
              group: t(locale, "common.buyer"),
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
