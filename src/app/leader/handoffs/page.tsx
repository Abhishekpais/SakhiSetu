import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { verifyHandoffAction } from "@/app/actions/leader";

export default async function LeaderHandoffsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const handoffs = await db.handoff.findMany({
    where: { order: { shgId: user.shgId } },
    include: { order: true, fromMember: true, toMember: true },
    orderBy: { createdAt: "desc" },
    take: 30,
  });

  return (
    <div data-sakhi-id="leader-handoffs-panel" className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "nav.leader.handoffs")}</h1>

      {handoffs.length === 0 ? (
        <EmptyState title={t(locale, "common.empty")} hint={t(locale, "member.handoff.rule")} />
      ) : (
        <div className="space-y-3">
          {handoffs.map((handoff) => (
            <Card key={handoff.id} title={`${handoff.fromMember.name} → ${handoff.toMember.name}`} subtitle={handoff.order.title}>
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={handoff.status === "VERIFIED" ? "success" : handoff.status === "DECLINED" ? "danger" : "warning"}>
                  {t(locale, `status.${handoff.status}`)}
                </Badge>
                <span className="text-sm text-muted">
                  {handoff.units} {handoff.order.unitLabel}
                </span>
              </div>
              {handoff.status === "ACCEPTED" ? (
                <form action={verifyHandoffAction} className="mt-2 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="orderId" value={handoff.orderId} />
                  <input type="hidden" name="handoffId" value={handoff.id} />
                  <input
                    name="units"
                    type="number"
                    min={1}
                    max={handoff.units}
                    defaultValue={handoff.units}
                    aria-label={t(locale, "leader.order.verifiedUnits")}
                    className={`${inputClass} w-28`}
                  />
                  <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white">
                    {t(locale, "leader.handoffs.verify")}
                  </button>
                </form>
              ) : null}
              <p className="mt-2 text-sm text-muted">{t(locale, "member.handoff.rule")}</p>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
