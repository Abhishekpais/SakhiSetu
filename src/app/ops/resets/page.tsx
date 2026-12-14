import { FlashNote } from "@/components/FlashNote";
import { Badge, Card, EmptyState, Table } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { approveAction, requestResetAction } from "@/app/actions/ops";
import { mockCalls } from "@/integrations/exotel/mock";

export default async function OpsResetsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const user = await requireRole("OPS");
  const locale = await getLocale();
  const sp = await searchParams;

  const [users, approvals, resets] = await Promise.all([
    db.user.findMany({ include: { member: true, buyer: true, opsStaff: true }, orderBy: { loginId: "asc" }, take: 30 }),
    db.approval.findMany({ where: { status: "REQUESTED" }, orderBy: { createdAt: "desc" } }),
    db.pinReset.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  const requesters = await db.user.findMany({ where: { id: { in: approvals.map((row) => row.requestedById) } } });
  const requesterName = (id: string) => requesters.find((row) => row.id === id)?.loginId ?? id;

  return (
    <div className="space-y-4">
      <FlashNote locale={locale} searchParams={sp} />
      <h1 className="text-2xl font-bold text-ink">{t(locale, "ops.resets.title")}</h1>
      <p className="text-sm text-muted">{t(locale, "ops.resets.body")}</p>

      <Card title={t(locale, "ops.resets.dual")}>
        {approvals.length === 0 ? (
          <EmptyState title={t(locale, "common.empty")} />
        ) : (
          <ul className="space-y-2">
            {approvals.map((approval) => (
              <li key={approval.id} className="flex flex-wrap items-center justify-between gap-2 rounded-card border-2 border-line bg-white p-3">
                <div>
                  <p className="font-semibold text-ink">
                    {approval.kind} · {approval.targetId}
                  </p>
                  <p className="text-xs text-muted">
                    {requesterName(approval.requestedById)} · {approval.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                  </p>
                </div>
                <form action={approveAction}>
                  <input type="hidden" name="approvalId" value={approval.id} />
                  <input type="hidden" name="back" value="/ops/resets" />
                  <button
                    type="submit"
                    disabled={approval.requestedById === user.id}
                    className="min-h-[44px] rounded-card border-2 border-teal bg-teal px-3 font-semibold text-white disabled:opacity-40"
                  >
                    {t(locale, "ops.resets.approve")}
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t(locale, "ops.resets.request")}>
        <Table columns={[t(locale, "common.loginId"), t(locale, "common.member"), t(locale, "common.status"), ""]}>
          {users.map((row) => (
            <tr key={row.id} className="border-b border-line last:border-0">
              <td className="px-3 py-2 font-mono text-sm">{row.loginId}</td>
              <td className="px-3 py-2 text-sm">{row.role}</td>
              <td className="px-3 py-2">
                <Badge tone={row.resetRequired ? "danger" : row.mustChangePin ? "warning" : "success"}>
                  {row.resetRequired ? "LOCKED" : row.mustChangePin ? "TEMP PIN" : "OK"}
                </Badge>
              </td>
              <td className="px-3 py-2">
                <form action={requestResetAction}>
                  <input type="hidden" name="userId" value={row.id} />
                  <button
                    type="submit"
                    disabled={row.id === user.id}
                    className="min-h-[44px] rounded-card border-2 border-line bg-white px-3 text-sm font-semibold text-ink disabled:opacity-40"
                  >
                    {t(locale, "ops.resets.request")}
                  </button>
                </form>
              </td>
            </tr>
          ))}
        </Table>
      </Card>

      <Card title={t(locale, "ops.health.calls")}>
        <ul className="space-y-1 text-sm text-muted">
          {resets.map((reset) => (
            <li key={reset.id}>
              {reset.channel} · {reset.status} · {reset.callRef}
            </li>
          ))}
          {mockCalls().slice(0, 5).map((call) => (
            <li key={call.callId}>
              mock · {call.flow} · {call.callId}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
