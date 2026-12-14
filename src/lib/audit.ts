import { db } from "./db";
import type { AuthUser } from "./session";

/** Every state change is audited. PIN values never appear in the log. */
export async function audit(
  actor: AuthUser | null,
  action: string,
  target: string,
  targetId?: string,
  meta?: Record<string, unknown>,
  ip?: string | null,
): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: actor?.id ?? null,
      actorRole: actor?.role ?? "SYSTEM",
      action,
      target,
      targetId: targetId ?? null,
      meta: meta ? JSON.stringify(meta) : null,
      ip: ip ?? null,
    },
  });
}
