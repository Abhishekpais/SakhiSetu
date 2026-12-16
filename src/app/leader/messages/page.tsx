import { FlashNote } from "@/components/FlashNote";
import { QuickOutreachPanel } from "@/components/QuickOutreachPanel";
import { Card, EmptyState } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";

export default async function LeaderMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string; orderId?: string; purpose?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const [members, orders, decisionVotes, sampleTasks] = await Promise.all([
    db.member.findMany({
      where: { shgId: user.shgId, active: true },
      orderBy: { memberNo: "asc" },
      select: { id: true, name: true, phone: true, phoneMasked: true, phoneType: true },
    }),
    db.order.findMany({
      where: { shgId: user.shgId, status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        code: true,
        title: true,
        units: true,
        unitLabel: true,
        quote: { select: { labourPaise: true } },
        vote: {
          select: {
            status: true,
            ballots: { select: { memberId: true } },
          },
        },
      },
      take: 10,
    }),
    db.orderDecisionVote.findMany({
      where: { status: "OPEN", order: { shgId: user.shgId } },
      include: {
        order: { select: { id: true, code: true, title: true, quote: { select: { labourPaise: true } } } },
        ballots: { select: { memberId: true } },
      },
      orderBy: { opensAt: "desc" },
    }),
    db.sampleTask.findMany({
      where: { status: { in: ["ASSIGNED", "IN_PROGRESS"] }, order: { shgId: user.shgId } },
      include: {
        order: { select: { id: true, code: true, title: true } },
        member: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const reachable = members.filter((member) => Boolean(member.phone));

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "leader.messages.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "leader.messages.body")}</p>

      {reachable.length === 0 ? (
        <Card>
          <EmptyState title={t(locale, "leader.messages.empty")} hint={t(locale, "leader.messages.body")} />
        </Card>
      ) : (
        <QuickOutreachPanel
          initialOrderId={sp.orderId}
          initialPurpose={
            sp.purpose === "sample_vote" || sp.purpose === "units" || sp.purpose === "sample_units"
              ? sp.purpose
              : sp.purpose === "vote"
                ? "vote"
                : undefined
          }
          orders={orders.map((o) => ({
            id: o.id,
            code: o.code,
            title: o.title,
            estimatedMemberPayPaise: Math.floor(
              (o.quote?.labourPaise ?? 0) / Math.max(1, members.length),
            ),
            voteStatus: o.vote?.status ?? null,
            votedMemberIds: o.vote?.ballots.map((b) => b.memberId) ?? [],
          }))}
          sampleVotes={decisionVotes.map((dv) => ({
            id: dv.id,
            orderId: dv.orderId,
            orderCode: dv.order.code,
            orderTitle: dv.order.title,
            estimatedMemberPayPaise: Math.floor(
              (dv.order.quote?.labourPaise ?? 0) / Math.max(1, members.length),
            ),
            kind: dv.kind,
            question: dv.question,
            votedMemberIds: dv.ballots.map((b) => b.memberId),
          }))}
          sampleTasks={sampleTasks.map((st) => ({
            id: st.id,
            orderId: st.orderId,
            orderCode: st.order.code,
            orderTitle: st.order.title,
            memberId: st.memberId,
            memberName: st.member.name,
            assignedUnits: st.assignedUnits,
            completedUnits: st.completedUnits,
          }))}
          members={reachable.map((m) => ({
            id: m.id,
            name: m.name,
            phone: m.phone ?? "",
            phoneMasked: m.phoneMasked,
            phoneType: m.phoneType === "KEYPAD" ? "KEYPAD" : "SMARTPHONE",
          }))}
        />
      )}
    </div>
  );
}
