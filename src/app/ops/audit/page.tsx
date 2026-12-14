import Link from "next/link";
import { Badge, Card, EmptyState, Table, inputClass } from "@/components/ui";
import { db } from "@/lib/db";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";

const QUICK_FILTERS = [
  "",
  "ORDER_CREATED",
  "WORK_ALLOCATED",
  "SAMPLE_SENT",
  "IVR_DTMF_PRESSED",
  "LEADER_NOTIFIED",
  "PAYOUT_RUN",
];

export default async function OpsAuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireRole("OPS");
  const locale = await getLocale();
  const { q } = await searchParams;
  const query = (q ?? "").trim();

  const rows = await db.auditLog.findMany({
    where: query ? { action: { contains: query } } : undefined,
    orderBy: { id: "desc" },
    take: 100,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "ops.audit.title")}</h1>
        <a
          href="/ops/audit/export"
          className="min-h-[44px] rounded-[8px] border border-teal bg-white px-3.5 py-2 text-sm font-semibold text-teal transition-colors hover:bg-surface-low"
        >
          {t(locale, "ops.audit.export")}
        </a>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_FILTERS.map((filter) => {
          const active = query === filter;
          return (
            <Link
              key={filter || "ALL"}
              href={filter ? `/ops/audit?q=${encodeURIComponent(filter)}` : "/ops/audit"}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "border-teal bg-teal text-white"
                  : "border-line bg-card text-ink hover:bg-surface-low"
              }`}
            >
              {filter || "All events"}
            </Link>
          );
        })}
      </div>

      <form className="flex flex-wrap gap-2" action="/ops/audit">
        <input
          name="q"
          defaultValue={query}
          placeholder="Filter by action (e.g. ORDER_CREATED)"
          aria-label="Search"
          className={`${inputClass} max-w-xs`}
        />
        <button
          type="submit"
          className="min-h-[44px] rounded-[8px] border border-line bg-white px-4 text-sm font-semibold text-ink transition-colors hover:bg-surface-low"
        >
          {t(locale, "common.confirm")}
        </button>
      </form>

      {rows.length === 0 ? (
        <EmptyState title={t(locale, "ops.audit.empty")} />
      ) : (
        <Card>
          <Table columns={["#", "When", "Actor", "Action", "Target", "Details"]}>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="font-mono px-4 py-2.5 text-xs tabular-nums">{row.id}</td>
                <td className="px-4 py-2.5 text-xs text-muted">
                  {row.createdAt.toISOString().slice(0, 16).replace("T", " ")}
                </td>
                <td className="px-4 py-2.5 text-sm">
                  <Badge tone="neutral">{row.actorRole}</Badge>
                </td>
                <td className="font-mono px-4 py-2.5 text-xs font-semibold text-ink">{row.action}</td>
                <td className="px-4 py-2.5 text-sm text-muted">
                  {row.target}
                  {row.targetId ? ` · ${row.targetId.slice(0, 8)}` : ""}
                </td>
                <td className="font-mono max-w-[240px] truncate px-4 py-2.5 text-xs text-muted">
                  {row.meta ?? "—"}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
