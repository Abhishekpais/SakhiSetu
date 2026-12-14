import { notFound } from "next/navigation";
import { flagTaskDisputeAction } from "@/app/actions/member";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, Money, inputClass } from "@/components/ui";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { formatRupees } from "@/lib/money";
import { requireRole } from "@/lib/auth";

export default async function MemberTasksPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;
  const member = await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const [allocations, updates] = await Promise.all([
    db.allocation.findMany({
      where: { memberId: member.id, units: { gt: 0 } },
      include: { order: { include: { quote: true } } },
      orderBy: { createdAt: "desc" },
    }),
    db.taskUpdate.findMany({
      where: { memberId: member.id },
      include: { order: { include: { quote: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "member.tasks.title")}</h1>

      {allocations.length === 0 ? (
        <EmptyState title={t(locale, "member.tasks.none")} hint={t(locale, "member.today.noTask")} />
      ) : (
        <div className="space-y-3">
          {allocations.map((allocation) => {
            const done = updates
              .filter((row) => row.orderId === allocation.orderId && row.status === "VERIFIED")
              .reduce((sum, row) => sum + row.units, 0);
            const label = t(locale, "member.tasks.assigned", {
              units: allocation.units,
              unit: allocation.order.unitLabel,
              title: allocation.order.title,
            });
            return (
              <Card key={allocation.id}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-lg font-bold text-ink">{allocation.order.title}</p>
                    <p className="text-muted">{label}</p>
                    <p className="mt-1 text-sm text-muted">
                      {t(locale, "member.today.confirmed", { units: done })}
                    </p>
                  </div>
                  <Badge tone={done >= allocation.units ? "success" : "warning"}>
                    {t(locale, `status.${allocation.order.status}`)}
                  </Badge>
                </div>
                <div className="mt-2">
                  <AudioButton text={label} locale={locale} label={t(locale, "common.speak")} />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card
        title="My Work Entries & Locked Rates"
        subtitle="Each entry snapshots the rate per unit at creation time so historical payouts stay locked"
      >
        {updates.length === 0 ? (
          <p className="text-sm text-muted">No work entries logged yet.</p>
        ) : (
          <div className="space-y-3">
            {updates.map((entry) => {
              const effectiveRate =
                entry.ratePaise > 0
                  ? entry.ratePaise
                  : Math.floor((entry.order.quote?.labourPaise ?? 0) / Math.max(1, entry.order.units));
              const totalPaise = entry.units * effectiveRate;
              return (
                <div key={entry.id} className="rounded-[10px] border border-line bg-surface-low/50 p-3.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-display font-bold text-ink">
                        {entry.order.code} · {entry.order.title}
                      </p>
                      <p className="text-sm tabular-nums text-muted">
                        {formatDateIN(entry.createdAt)} · {entry.units} {entry.order.unitLabel} ×{" "}
                        {formatRupees(effectiveRate)} ={" "}
                        <span className="font-bold text-teal">
                          <Money paise={totalPaise} />
                        </span>
                      </p>
                      {entry.note ? <p className="mt-1 text-xs text-muted">Note: {entry.note}</p> : null}
                      {entry.rejectionReason ? (
                        <p className="mt-1 text-xs font-semibold text-danger">
                          Rejected ({formatDateIN(entry.reviewedAt)}): {entry.rejectionReason}
                        </p>
                      ) : null}
                      {entry.disputeStatus ? (
                        <p className="mt-1 text-xs font-semibold text-warning">
                          Dispute ({entry.disputeStatus}): {entry.disputeReason}
                        </p>
                      ) : null}
                    </div>
                    <Badge
                      tone={
                        entry.status === "REJECTED"
                          ? "danger"
                          : entry.disputeStatus === "OPEN"
                            ? "warning"
                            : "success"
                      }
                    >
                      {entry.status}
                    </Badge>
                  </div>

                  {entry.disputeStatus !== "OPEN" ? (
                    <form action={flagTaskDisputeAction} className="mt-2 flex flex-wrap gap-2">
                      <input type="hidden" name="taskUpdateId" value={entry.id} />
                      <input
                        name="reason"
                        required
                        placeholder="Discrepancy reason (e.g. count or rate mismatch)"
                        className={`${inputClass} max-w-sm py-1.5 text-sm`}
                      />
                      <button
                        type="submit"
                        className="min-h-[38px] rounded-[8px] border border-warning/60 bg-gold-soft px-3 text-xs font-semibold text-ink hover:bg-marigold/30"
                      >
                        Raise Correction / Dispute
                      </button>
                    </form>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
