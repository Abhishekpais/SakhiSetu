import { FlashNote } from "@/components/FlashNote";
import { QuickOutreachPanel } from "@/components/QuickOutreachPanel";
import { Card, EmptyState } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";

export default async function LeaderMessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const [members, orders] = await Promise.all([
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
        vote: {
          select: {
            status: true,
            ballots: { select: { memberId: true } },
          },
        },
      },
      take: 10,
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
          orders={orders.map((o) => ({
            id: o.id,
            code: o.code,
            title: o.title,
            voteStatus: o.vote?.status ?? null,
            votedMemberIds: o.vote?.ballots.map((b) => b.memberId) ?? [],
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
