import { notFound } from "next/navigation";
import { Badge, Card, EmptyState, Money, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";

export default async function MemberLedgerPage() {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();

  const member = await db.member.findUnique({ where: { userId: user.id }, include: { shg: true } });
  if (!member) notFound();

  const events = await db.ledgerEvent.findMany({
    where: { shgId: member.shgId },
    include: { member: true },
    orderBy: { id: "desc" },
    take: 40,
  });
  const balance = events.reduce((sum, event) => sum + event.amountPaise, 0);

  return (
    <div data-sakhi-id="member-ledger-panel" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-ink">{t(locale, "member.ledger.title")}</h1>
        <Badge tone="neutral">{t(locale, "common.readOnly")}</Badge>
      </div>
      <p className="text-sm text-muted">{t(locale, "member.pay.ledgerBody")}</p>

      <Card tone="plain">
        <p className="text-sm text-muted">{t(locale, "member.ledger.balance")}</p>
        <p className="text-3xl">
          <Money paise={balance} />
        </p>
      </Card>

      {events.length === 0 ? (
        <EmptyState title={t(locale, "member.ledger.empty")} />
      ) : (
        <Table columns={[t(locale, "common.status"), t(locale, "common.amount"), t(locale, "common.why")]}>
          {events.map((event) => (
            <tr key={event.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 text-sm text-ink">{event.kind.replaceAll("_", " ").toLowerCase()}</td>
              <td className="px-3 py-2 text-sm">
                <Money paise={event.amountPaise} bold={false} />
              </td>
              <td className="px-3 py-2 text-sm text-muted">{event.memo}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
