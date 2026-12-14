import Link from "next/link";
import { Badge, Card, EmptyState, inputClass } from "@/components/ui";
import { getLocale, t } from "@/lib/i18n";
import { requireRole } from "@/lib/auth";
import { readGroupStats } from "@/lib/services/groups";

export default async function BuyerGroupsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; village?: string }>;
}) {
  await requireRole("BUYER");
  const locale = await getLocale();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().toLowerCase();
  const villageFilter = (sp.village ?? "").trim();

  const allGroups = await readGroupStats();
  const villages = [...new Set(allGroups.map((g) => g.village))].sort();
  const groups = allGroups.filter((group) => {
    if (villageFilter && group.village !== villageFilter) return false;
    if (q) {
      const hay = `${group.name} ${group.code} ${group.village}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-bold text-ink">{t(locale, "buyer.groups.title")}</h1>
        <p className="text-sm text-muted">{t(locale, "buyer.groups.subtitle")}</p>
      </div>

      <form action="/buyer/groups" className="flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder="Search SHG name, code, or village..."
          aria-label="Search SHGs"
          className={`${inputClass} max-w-xs`}
        />
        <select
          name="village"
          defaultValue={villageFilter}
          aria-label="Filter by location"
          className={`${inputClass} max-w-[200px]`}
        >
          <option value="">All locations</option>
          {villages.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-dark"
        >
          Filter
        </button>
      </form>

      {groups.length === 0 ? (
        <EmptyState title={t(locale, "buyer.groups.noOrders")} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {groups.map((group) => (
            <Card key={group.id} title={group.name} subtitle={`${group.code} · ${group.village}`}>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge tone="gold">
                  {group.ratingAvg === null
                    ? t(locale, "buyer.groups.none")
                    : `★ ${group.ratingAvg.toFixed(1)} (${group.ratingCount})`}
                </Badge>
                <Badge tone="info">
                  {t(locale, "buyer.groups.years")}: {group.yearsActive}
                </Badge>
                <Badge tone="neutral">
                  {t(locale, "buyer.groups.members")}: {group.members}
                </Badge>
              </div>

              <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-muted">{t(locale, "buyer.groups.orders")}</dt>
                  <dd className="font-bold tabular-nums text-ink">{group.orders}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t(locale, "buyer.groups.delivered")}</dt>
                  <dd className="font-bold tabular-nums text-ink">{group.delivered}</dd>
                </div>
                <div>
                  <dt className="text-muted">{t(locale, "buyer.groups.ontime")}</dt>
                  <dd className="font-bold tabular-nums text-ink">
                    {group.delivered > 0 ? `${group.onTimePct}%` : "—"}
                  </dd>
                </div>
              </dl>

              <Link
                href={`/buyer/groups/${group.id}`}
                className="mt-3 inline-flex min-h-[44px] items-center rounded-[8px] border border-teal bg-white px-3.5 text-sm font-semibold text-teal transition-colors hover:bg-surface-low"
              >
                {t(locale, "buyer.groups.open")} →
              </Link>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
