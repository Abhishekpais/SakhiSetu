import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { voteAction } from "@/app/actions/member";

export default async function MemberVotePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const sp = await searchParams;

  const member = await db.member.findUnique({ where: { userId: user.id } });
  if (!member) notFound();

  const vote = await db.vote.findFirst({
    where: { status: "OPEN", order: { shgId: member.shgId, status: "VOTING" } },
    include: { order: true },
  });

  const myBallot = vote
    ? await db.ballot.findUnique({ where: { voteId_memberId: { voteId: vote.id, memberId: member.id } } })
    : null;

  const question = vote
    ? t(locale, "member.vote.question", {
        units: vote.order.units,
        unit: vote.order.unitLabel,
        title: vote.order.title,
      })
    : "";

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "member.vote.title")}</h1>

      {!vote ? (
        <EmptyState title={t(locale, "member.vote.outside")} hint={t(locale, "member.vote.rules", { quorum: 60 })} />
      ) : (
        <Card tone="today" title={vote.order.title}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-semibold text-ink">{question}</p>
            <Badge tone="info">{t(locale, "status.VOTING")}</Badge>
          </div>
          <div className="mt-1">
            <AudioButton text={question} locale={locale} label={t(locale, "common.speak")} />
          </div>
          <p className="mt-2 text-sm text-muted">{t(locale, "member.vote.rules", { quorum: vote.quorumPct })}</p>

          {myBallot ? (
            <p className="mt-4 rounded-card border-2 border-success bg-[#e7f2e8] p-3 font-bold text-ink">
              {t(locale, "member.vote.already")}
            </p>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <form action={voteAction}>
                <input type="hidden" name="orderId" value={vote.orderId} />
                <input type="hidden" name="choice" value="YES" />
                <button
                  type="submit"
                  data-sakhi-id="vote-yes-btn"
                  className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-card border-2 border-success bg-success px-4 text-xl font-bold text-white"
                >
                  <span aria-hidden="true">✔</span>
                  {t(locale, "member.vote.yes")}
                </button>
              </form>
              <form action={voteAction}>
                <input type="hidden" name="orderId" value={vote.orderId} />
                <input type="hidden" name="choice" value="NO" />
                <button
                  type="submit"
                  data-sakhi-id="vote-no-btn"
                  className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-card border-2 border-danger bg-white px-4 text-xl font-bold text-danger"
                >
                  <span aria-hidden="true">✕</span>
                  {t(locale, "member.vote.no")}
                </button>
              </form>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
