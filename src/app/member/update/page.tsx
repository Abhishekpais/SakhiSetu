import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { FlashNote } from "@/components/FlashNote";
import { UnitStepper } from "@/components/UnitStepper";
import { Card, EmptyState } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { submitUnitsAction } from "@/app/actions/member";

export default async function MemberUpdatePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  const member = await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const allocation = await db.allocation.findFirst({
    where: {
      memberId: member.id,
      units: { gt: 0 },
      order: { status: { in: ["IN_PRODUCTION", "DELIVERY_PENDING"] } },
    },
    include: { order: { include: { quote: true } } },
    orderBy: { createdAt: "desc" },
  });

  const confirmedAgg = allocation
    ? await db.taskUpdate.aggregate({
        where: { memberId: member.id, orderId: allocation.orderId, status: "VERIFIED" },
        _sum: { units: true },
      })
    : null;
  const confirmed = confirmedAgg?._sum.units ?? 0;
  const remaining = allocation ? Math.max(0, allocation.units - confirmed) : 0;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "member.update.title")}</h1>

      {!allocation || remaining <= 0 ? (
        <EmptyState title={t(locale, "member.update.needTask")} hint={t(locale, "member.today.noTask")} />
      ) : (
        <Card
          title={allocation.order.title}
          subtitle={`${remaining} ${allocation.order.unitLabel} remaining (${confirmed} of ${allocation.units} confirmed)`}
        >
          <div data-sakhi-id="member-update-form">
            <UnitStepper
            ownerId={user.id}
            orderId={allocation.orderId}
            clientId={randomUUID()}
            max={remaining}
            ratePaise={Math.floor((allocation.order.quote?.labourPaise ?? 0) / allocation.order.units)}
            locale={locale}
            labels={{
              question: t(locale, "member.update.question"),
              readBackTemplate: t(locale, "member.update.readBack"),
              unit: allocation.order.unitLabel,
              save: t(locale, "common.confirm"),
              decrease: t(locale, "member.update.decrease"),
              increase: t(locale, "member.update.increase"),
              amount: t(locale, "common.amount"),
              queued: t(locale, "member.update.queued"),
            }}
            submit={submitUnitsAction}
          />
          </div>
        </Card>
      )}
    </div>
  );
}
