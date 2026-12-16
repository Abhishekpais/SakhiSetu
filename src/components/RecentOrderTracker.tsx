import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import { t, type Locale } from "@/lib/i18n";

const STAGES = [
  { key: "sample", label: "Sample & Quote" },
  { key: "vote", label: "Group Vote" },
  { key: "production", label: "Production" },
  { key: "delivery", label: "Delivery" },
  { key: "payout", label: "Payout" },
  { key: "closed", label: "Closed" },
] as const;

export function stageIndexForStatus(status: string): number {
  switch (status) {
    case "DRAFT":
    case "CREATED":
    case "QUOTED":
    case "SAMPLE_PENDING":
    case "SAMPLE_APPROVED":
      return 0;
    case "VOTING":
    case "VOTE_PASSED":
    case "VOTE_REJECTED":
      return 1;
    case "IN_PRODUCTION":
      return 2;
    case "DELIVERY_PENDING":
    case "DELIVERED":
      return 3;
    case "PAYOUT_READY":
    case "PROCESSING":
    case "FAILED":
      return 4;
    case "CLOSED":
      return 5;
    default:
      return 0;
  }
}

export function RecentOrderTracker({
  locale,
  order,
  href,
  subtitleExtra,
}: {
  locale: Locale;
  order: {
    id: string;
    code: string;
    title: string;
    status: string;
    units: number;
    unitLabel: string;
    dueAt: Date;
  } | null;
  href?: string;
  subtitleExtra?: string;
}) {
  if (!order) {
    return (
      <Card title="Recent Order Tracking">
        <p className="text-sm text-muted">No recent orders to track yet.</p>
      </Card>
    );
  }

  const activeIdx = stageIndexForStatus(order.status);
  const isRejected = order.status === "VOTE_REJECTED";
  const isClosed = order.status === "CLOSED";
  const statusLabel = t(locale, `status.${order.status}`);
  const progressPct = isClosed ? 100 : Math.round(((activeIdx + 0.5) / STAGES.length) * 100);

  return (
    <div data-sakhi-id="recent-order-tracker">
      <Card title="Recent Order Tracking">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="font-bold text-ink">
              {order.code} · {order.title}
            </p>
            <p className="text-xs text-muted">
              {order.units} {order.unitLabel} · Due{" "}
              {order.dueAt.toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                timeZone: "Asia/Kolkata",
              })}
              {subtitleExtra ? ` · ${subtitleExtra}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={isRejected ? "danger" : isClosed ? "success" : "info"}>
              {statusLabel}
            </Badge>
            {href ? (
              <Link
                href={href}
                prefetch={false}
                className="rounded-[8px] border border-teal bg-white px-2.5 py-1 text-xs font-bold text-teal hover:bg-[#eef5f3]"
              >
                Open →
              </Link>
            ) : null}
          </div>
        </div>

        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-surface-low">
          <div
            className={`h-full rounded-full transition-all ${
              isRejected ? "bg-danger" : isClosed ? "bg-success" : "bg-teal"
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <ol className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {STAGES.map((stage, idx) => {
            const done = isClosed || (!isRejected && idx < activeIdx);
            const current = idx === activeIdx && !isClosed;
            return (
              <li
                key={stage.key}
                className={`rounded-[8px] border px-2 py-1.5 text-center text-[11px] font-semibold ${
                  current && isRejected
                    ? "border-danger bg-red-50 text-danger"
                    : current
                      ? "border-teal bg-[#eef5f3] font-bold text-teal"
                      : done
                        ? "border-success/40 bg-[#e7f2e8] text-success"
                        : "border-line bg-surface-low text-muted"
                }`}
              >
                <span aria-hidden="true" className="mr-1">
                  {current && isRejected ? "✕" : done ? "✓" : current ? "●" : "○"}
                </span>
                {stage.label}
              </li>
            );
          })}
        </ol>
      </Card>
    </div>
  );
}
