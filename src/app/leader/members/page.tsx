import { saveGroupMinuteAction, updateMemberPhoneTypeAction } from "@/app/actions/leader";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { MemberInviteCard } from "@/components/MemberInviteCard";
import { Badge, Card, Table, inputClass } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { formatRupees } from "@/lib/money";

export default async function LeaderMembersPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("LEADER");
  const locale = await getLocale();
  const sp = await searchParams;
  if (!user.shgId) throw new Error("no SHG");

  const [shg, members, minutes] = await Promise.all([
    db.shg.findUnique({
      where: { id: user.shgId },
      select: { code: true, name: true },
    }),
    db.member.findMany({
      where: { shgId: user.shgId },
      include: {
        user: true,
        paySlips: true,
        ballots: { select: { id: true } },
        taskUpdates: {
          where: { status: "VERIFIED" },
          include: { order: { select: { units: true, quote: { select: { labourPaise: true } } } } },
        },
      },
      orderBy: { memberNo: "asc" },
    }),
    db.minute.findMany({
      where: { shgId: user.shgId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
  ]);

  return (
    <div data-sakhi-id="leader-members-list" className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "leader.members.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "common.pinNeverShared")}</p>

      {shg ? <MemberInviteCard shgCode={shg.code} shgName={shg.name} /> : null}

      <Table
        columns={[
          t(locale, "common.loginId"),
          t(locale, "common.name"),
          "Phone Type",
          t(locale, "common.status"),
          t(locale, "common.units"),
          "Votes",
          t(locale, "common.amount"),
        ]}
      >
        {members.map((member) => {
          const units = member.taskUpdates.reduce((sum, row) => sum + row.units, 0);
          const slipOrderIds = new Set(member.paySlips.map((s) => s.orderId));
          const paid = member.paySlips.reduce((sum, row) => sum + row.amountPaise, 0);
          const activeEarned = member.taskUpdates
            .filter((row) => !slipOrderIds.has(row.orderId))
            .reduce((sum, row) => {
              const rate =
                row.ratePaise > 0
                  ? row.ratePaise
                  : Math.floor((row.order.quote?.labourPaise ?? 0) / Math.max(1, row.order.units));
              return sum + row.units * rate;
            }, 0);
          const totalEarned = paid + activeEarned;
          const isKeypad = member.phoneType === "KEYPAD";
          return (
            <tr key={member.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 font-mono text-sm">{member.user.loginId}</td>
              <td className="px-3 py-2 font-semibold text-ink">{member.name}</td>
              <td className="px-3 py-2">
                <form action={updateMemberPhoneTypeAction} className="inline-flex items-center gap-1.5">
                  <input type="hidden" name="memberId" value={member.id} />
                  <input type="hidden" name="phoneType" value={isKeypad ? "SMARTPHONE" : "KEYPAD"} />
                  <Badge tone={isKeypad ? "gold" : "info"}>
                    {isKeypad ? "📞 Keypad" : "📱 Smartphone"}
                  </Badge>
                  <button
                    type="submit"
                    title="Switch phone type"
                    className="rounded border border-line bg-white px-1.5 py-0.5 text-[11px] font-semibold text-teal hover:bg-[#eef5f3]"
                  >
                    Switch
                  </button>
                </form>
              </td>
              <td className="px-3 py-2">
                <Badge tone={member.active ? "success" : "neutral"}>
                  {member.active ? t(locale, "common.done") : t(locale, "common.pending")}
                </Badge>
              </td>
              <td className="px-3 py-2 font-semibold tabular-nums">{units}</td>
              <td className="px-3 py-2 text-sm tabular-nums text-muted">{member.ballots.length}</td>
              <td className="px-3 py-2 tabular-nums">
                <span className="font-semibold text-ink">{formatRupees(totalEarned)}</span>
                {activeEarned > 0 ? (
                  <span className="block text-[11px] text-teal">
                    {paid > 0
                      ? `Paid ${formatRupees(paid)} + ${formatRupees(activeEarned)} earned`
                      : `${formatRupees(activeEarned)} earned (in production)`}
                  </span>
                ) : null}
              </td>
            </tr>
          );
        })}
      </Table>

      <Card
        title="Digital Meeting Records &amp; Group Decisions"
        subtitle="Record SHG meetings, attendance, and collective decisions (read-back enabled)"
      >
        <form action={saveGroupMinuteAction} className="grid gap-2 sm:grid-cols-4">
          <input
            name="title"
            required
            placeholder="Meeting title / agenda"
            className={`${inputClass} sm:col-span-2`}
          />
          <input
            name="meetingDate"
            type="date"
            defaultValue={new Date().toISOString().slice(0, 10)}
            className={inputClass}
          />
          <input
            name="attendeesCount"
            type="number"
            min="1"
            defaultValue={members.length}
            placeholder="Attendees"
            className={inputClass}
          />
          <textarea
            name="text"
            required
            rows={2}
            placeholder="Record decisions, work allocation agreement, or next meeting reminder..."
            className={`${inputClass} sm:col-span-3`}
          />
          <button
            type="submit"
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark"
          >
            Save Meeting Record
          </button>
        </form>

        {minutes.length > 0 ? (
          <ul className="mt-4 divide-y divide-line">
            {minutes.map((m) => (
              <li key={m.id} className="flex flex-wrap items-start justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="font-semibold text-ink">
                    {m.title ?? "Order / Group Minute"}
                    {m.attendeesCount ? ` · ${m.attendeesCount} attended` : ""}
                  </p>
                  <p className="text-sm text-ink">{m.text}</p>
                  <p className="text-xs text-muted">{formatDateIN(m.meetingDate ?? m.createdAt)}</p>
                </div>
                <AudioButton text={m.text} locale={locale} label={t(locale, "common.speak")} compact />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted">No meeting records saved yet.</p>
        )}
      </Card>
    </div>
  );
}
