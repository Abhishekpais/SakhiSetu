import { SampleWorkflowProgress } from "@/components/SampleWorkflowProgress";
import { Badge, Card, EmptyState } from "@/components/ui";
import { requireRole } from "@/lib/auth";
import { formatDateIN } from "@/lib/date";
import { db } from "@/lib/db";
import { formatRupees } from "@/lib/money";

export default async function OpsSamplesPage() {
  await requireRole("OPS");

  const proposals = await db.sampleProposal.findMany({
    include: {
      shg: { select: { name: true, code: true } },
      buyer: { select: { org: true } },
      votes: { orderBy: { openedAt: "desc" } },
      logs: { orderBy: { createdAt: "desc" }, take: 5 },
    },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">
          Sample Approval &amp; Voting Audit (Ops)
        </h1>
        <p className="text-sm text-muted">
          Monitor SHG pre-sample votes, buyer approvals, final SHG bulk approvals, and audit trails.
        </p>
      </div>

      {proposals.length === 0 ? (
        <EmptyState title="No sample approval workflows recorded yet" />
      ) : (
        <div className="space-y-4">
          {proposals.map((p) => (
            <Card
              key={p.id}
              title={`${p.title} (${p.code})`}
              subtitle={`${p.shg.name} (${p.shg.code}) · ${p.buyer?.org ?? "Buyer"} · ${p.quantity} ${p.unitLabel} · ${formatRupees(p.proposedPricePaise || p.budgetPaise)}/unit`}
            >
              <div className="space-y-3">
                <SampleWorkflowProgress status={p.workflowStatus} />

                <div className="flex flex-wrap gap-2 text-xs">
                  {p.votes.map((v) => (
                    <Badge
                      key={v.id}
                      tone={v.status === "PASSED" ? "success" : v.status === "REJECTED" ? "danger" : "gold"}
                    >
                      {v.voteKind} R{v.roundNumber}: {v.status} (Y:{v.yesCount} N:{v.noCount} A:{v.abstainCount})
                    </Badge>
                  ))}
                </div>

                {p.logs.length > 0 ? (
                  <ul className="space-y-1 border-t border-line pt-2 text-xs text-muted">
                    {p.logs.map((log) => (
                      <li key={log.id}>
                        <span className="font-semibold text-ink">
                          {log.actorName} ({log.actorRole})
                        </span>{" "}
                        · {log.action} {log.note ? `— ${log.note}` : ""} · {formatDateIN(log.createdAt)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
