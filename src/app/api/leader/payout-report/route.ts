import { requireRole } from "@/lib/auth";
import { formatDateIN, maskBankAccount } from "@/lib/date";
import { db } from "@/lib/db";

/**
 * GET /api/leader/payout-report?batchId=...
 * Exports a CSV Group Payout Report for physical SHG record-keeping.
 */
export async function GET(request: Request): Promise<Response> {
  const user = await requireRole("LEADER");
  if (!user.shgId) return new Response("Forbidden", { status: 403 });

  const url = new URL(request.url);
  const batchId = url.searchParams.get("batchId") ?? "";

  const batch = await db.payoutBatch.findFirst({
    where: batchId ? { id: batchId, shgId: user.shgId } : { shgId: user.shgId },
    include: {
      shg: true,
      items: { include: { member: true }, orderBy: { member: { memberNo: "asc" } } },
      adjustments: { include: { member: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!batch) {
    return new Response("Batch not found", { status: 404 });
  }

  const lines: string[] = [
    [
      "SHG",
      "Bank Account",
      "Period",
      "Batch Status",
      "Member",
      "Units",
      "Gross (INR)",
      "Adjustments (INR)",
      "Net Payout (INR)",
      "Transfer Status",
      "UTR Reference",
      "Paid Date",
    ].join(","),
  ];

  for (const item of batch.items) {
    lines.push(
      [
        `"${batch.shg.name.replace(/"/g, '""')}"`,
        `"${maskBankAccount(batch.shg.bankAccount)}"`,
        `"${batch.periodLabel.replace(/"/g, '""')}"`,
        batch.status,
        `"${item.member.name.replace(/"/g, '""')}"`,
        item.units,
        (item.grossPaise / 100).toFixed(2),
        (item.adjustmentPaise / 100).toFixed(2),
        (item.netPaise / 100).toFixed(2),
        item.transferStatus,
        `"${(item.utr ?? "").replace(/"/g, '""')}"`,
        formatDateIN(item.paidAt),
      ].join(","),
    );
  }

  return new Response(lines.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="shg-payout-report-${batch.id.slice(0, 8)}.csv"`,
    },
  });
}
