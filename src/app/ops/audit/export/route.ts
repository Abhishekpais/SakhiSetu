import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/session";

function cell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function GET(): Promise<Response> {
  const user = await getSessionUser();
  if (!user || user.role !== "OPS") {
    return new Response("not allowed", { status: 403 });
  }

  const rows = await db.auditLog.findMany({ orderBy: { id: "desc" }, take: 5000 });
  const header = ["id", "createdAt", "actorRole", "action", "target", "targetId", "ip", "meta"];
  const body = rows.map((row) =>
    [row.id, row.createdAt.toISOString(), row.actorRole, row.action, row.target, row.targetId, row.ip, row.meta].map(cell).join(","),
  );

  return new Response([header.join(","), ...body].join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="sakhisetu-audit.csv"',
      "Cache-Control": "no-store",
    },
  });
}
