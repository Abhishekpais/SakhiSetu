import { notFound } from "next/navigation";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, Field, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { requestHandoffAction, respondHandoffAction } from "@/app/actions/member";

export default async function MemberHandoffPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  const member = await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const [allocation, others, incoming, outgoing] = await Promise.all([
    db.allocation.findFirst({
      where: { memberId: member.id, order: { status: "IN_PRODUCTION" } },
      include: { order: true },
    }),
    db.member.findMany({ where: { shgId: member.shgId, active: true, id: { not: member.id } }, orderBy: { memberNo: "asc" } }),
    db.handoff.findMany({ where: { toMemberId: member.id, status: "REQUESTED" }, include: { fromMember: true, order: true } }),
    db.handoff.findMany({
      where: { fromMemberId: member.id },
      include: { toMember: true, order: true },
      orderBy: { createdAt: "desc" },
      take: 5,
    }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "member.handoff.title")}</h1>

      {incoming.length > 0 ? (
        <div data-sakhi-id="member-handoff-form">
        <Card tone="today" title={t(locale, "member.handoff.incoming")}>
          <div className="space-y-3">
            {incoming.map((handoff) => (
              <div key={handoff.id} className="rounded-card border-2 border-line bg-white p-3">
                <p className="font-semibold text-ink">
                  {handoff.fromMember.name} · {handoff.units} {handoff.order.unitLabel}
                </p>
                <p className="text-sm text-muted">{handoff.order.title}</p>
                <div className="mt-2 flex gap-2">
                  <form action={respondHandoffAction}>
                    <input type="hidden" name="handoffId" value={handoff.id} />
                    <input type="hidden" name="accept" value="1" />
                    <button type="submit" className="min-h-[56px] rounded-card border-2 border-success bg-success px-4 font-bold text-white">
                      ✔ {t(locale, "member.handoff.accept")}
                    </button>
                  </form>
                  <form action={respondHandoffAction}>
                    <input type="hidden" name="handoffId" value={handoff.id} />
                    <input type="hidden" name="accept" value="0" />
                    <button type="submit" className="min-h-[56px] rounded-card border-2 border-line bg-white px-4 font-bold text-ink">
                      {t(locale, "member.handoff.decline")}
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        </Card>
        </div>
      ) : null}

      {allocation ? (
        <Card title={t(locale, "member.handoff.question")} subtitle={t(locale, "member.handoff.rule")}>
          <form action={requestHandoffAction} className="space-y-3">
            <input type="hidden" name="orderId" value={allocation.orderId} />
            <Field label={t(locale, "member.handoff.helper")}>
              <select name="toMemberId" required className={inputClass} defaultValue="">
                <option value="" disabled>
                  {t(locale, "member.handoff.helper")}
                </option>
                {others.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t(locale, "member.handoff.units")}>
              <input
                name="units"
                type="number"
                inputMode="numeric"
                min={1}
                max={allocation.units}
                defaultValue={1}
                required
                className={inputClass}
              />
            </Field>
            <button type="submit" className="min-h-[64px] rounded-card border-2 border-teal bg-teal px-6 text-lg font-bold text-white">
              ⇄ {t(locale, "member.handoff.send")}
            </button>
          </form>
        </Card>
      ) : (
        <EmptyState title={t(locale, "member.update.needTask")} hint={t(locale, "member.today.noTask")} />
      )}

      {outgoing.length > 0 ? (
        <Card title={t(locale, "member.handoff.status")}>
          <ul className="space-y-2">
            {outgoing.map((handoff) => (
              <li key={handoff.id} className="flex items-center justify-between gap-2 border-b border-line pb-2 last:border-0">
                <span className="text-ink">
                  {handoff.toMember.name} · {handoff.units} {handoff.order.unitLabel}
                </span>
                <Badge tone={handoff.status === "VERIFIED" ? "success" : handoff.status === "DECLINED" ? "danger" : "warning"}>
                  {t(locale, `status.${handoff.status}`)}
                </Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
