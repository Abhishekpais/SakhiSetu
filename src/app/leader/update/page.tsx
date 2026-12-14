import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { FlashNote } from "@/components/FlashNote";
import { UnitStepper } from "@/components/UnitStepper";
import { Card, EmptyState, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { recordLeaderUnitsAction, submitLeaderOwnUnitsAction } from "@/app/actions/leader";

export default async function LeaderUpdateUnitsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const member = user.memberId
    ? await db.member.findUnique({ where: { id: user.memberId } })
    : await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const [myAllocation, activeOrders] = await Promise.all([
    db.allocation.findFirst({
      where: {
        memberId: member.id,
        units: { gt: 0 },
        order: { status: { in: ["IN_PRODUCTION", "DELIVERY_PENDING"] } },
      },
      include: { order: { include: { quote: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.order.findMany({
      where: { shgId: user.shgId, status: "IN_PRODUCTION" },
      include: {
        allocations: { include: { member: true } },
        taskUpdates: { where: { status: "VERIFIED" } },
      },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  const confirmedAgg = myAllocation
    ? await db.taskUpdate.aggregate({
        where: { memberId: member.id, orderId: myAllocation.orderId, status: "VERIFIED" },
        _sum: { units: true },
      })
    : null;
  const confirmed = confirmedAgg?._sum.units ?? 0;
  const remaining = myAllocation ? Math.max(0, myAllocation.units - confirmed) : 0;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "member.update.title")}</h1>

      {!myAllocation || remaining <= 0 ? (
        <EmptyState title={t(locale, "member.update.needTask")} hint={t(locale, "member.today.noTask")} />
      ) : (
        <Card
          title={`My Work: ${myAllocation.order.title} (${myAllocation.order.code})`}
          subtitle={`${remaining} ${myAllocation.order.unitLabel} remaining (${confirmed} of ${myAllocation.units} confirmed)`}
        >
          <div data-sakhi-id="leader-update-form">
            <UnitStepper
              ownerId={user.id}
              orderId={myAllocation.orderId}
              clientId={randomUUID()}
              max={remaining}
              ratePaise={Math.floor((myAllocation.order.quote?.labourPaise ?? 0) / myAllocation.order.units)}
              locale={locale}
              labels={{
                question: t(locale, "member.update.question"),
                readBackTemplate: t(locale, "member.update.readBack"),
                unit: myAllocation.order.unitLabel,
                save: t(locale, "common.confirm"),
                decrease: t(locale, "member.update.decrease"),
                increase: t(locale, "member.update.increase"),
                amount: t(locale, "common.amount"),
                queued: t(locale, "member.update.queued"),
              }}
              submit={submitLeaderOwnUnitsAction}
            />
          </div>
        </Card>
      )}

      {activeOrders.length > 0 ? (
        <Card
          title="Group Production Updates (Leader)"
          subtitle="Record units produced for any member on an active order"
        >
          <div className="space-y-3">
            {activeOrders.map((order) => {
              const doneMap = new Map<string, number>();
              for (const u of order.taskUpdates) {
                doneMap.set(u.memberId, (doneMap.get(u.memberId) ?? 0) + u.units);
              }
              return (
                <form
                  key={order.id}
                  action={recordLeaderUnitsAction}
                  className="space-y-2 rounded-card border border-line bg-surface-low p-3"
                >
                  <input type="hidden" name="orderId" value={order.id} />
                  <p className="text-sm font-bold text-ink">
                    {order.code} — {order.title}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <select name="memberId" required className={inputClass} defaultValue={member.id}>
                      {order.allocations.map((a) => {
                        const done = doneMap.get(a.memberId) ?? 0;
                        const left = Math.max(0, a.units - done);
                        return (
                          <option key={a.memberId} value={a.memberId}>
                            {a.member.name} ({done}/{a.units} done, {left} left)
                          </option>
                        );
                      })}
                    </select>
                    <input
                      name="units"
                      type="number"
                      min={1}
                      max={order.units}
                      defaultValue={1}
                      required
                      aria-label="Units produced"
                      className={inputClass}
                    />
                    <button
                      type="submit"
                      className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-4 text-sm font-bold text-white"
                    >
                      ✓ Save Units
                    </button>
                  </div>
                </form>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
