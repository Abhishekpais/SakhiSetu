import { notFound } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { Card } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";

export default async function MemberHelpPage() {
  const user = await requireRole("MEMBER");
  const locale = await getLocale();
  const member = await db.member.findUnique({ where: { userId: user.id }, include: { shg: true } });
  if (!member) notFound();

  const leader = await db.member.findFirst({
    where: { shgId: member.shgId, user: { role: "LEADER" } },
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-ink">{t(locale, "member.help.title")}</h1>

      <Card title={t(locale, "member.help.audio")} subtitle={t(locale, "member.help.body")}>
        <AudioButton text={t(locale, "member.help.audioText")} locale={locale} label={t(locale, "common.speak")} />
      </Card>

      <Card title={t(locale, "member.help.leaderName")}>
        <p className="text-lg font-semibold text-ink">{leader?.name ?? "—"}</p>
        <p className="text-muted">{leader?.phoneMasked ?? ""}</p>
      </Card>

      <Card title={t(locale, "common.help")}>
        <p className="text-ink">{t(locale, "member.handoff.rule")}</p>
        <p className="mt-2 text-ink">{t(locale, "common.pinNeverShared")}</p>
      </Card>
    </div>
  );
}
