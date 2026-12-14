import { getSessionUser } from "@/lib/session";
import { recordTaskUpdate } from "@/lib/services/orders";
import { errorCode } from "@/lib/flash";

/**
 * Session-authenticated endpoint for queued member updates. It exists because a
 * server action cannot be replayed from a queue; it calls the same service, so
 * the allocation cap and the client-id idempotency still apply.
 */
export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin) {
    const reqOrigin = new URL(request.url).origin;
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    const proto = request.headers.get("x-forwarded-proto") ?? (reqOrigin.startsWith("https") ? "https" : "http");
    const allowedOrigins = new Set([reqOrigin]);
    if (host) {
      allowedOrigins.add(`${proto}://${host}`);
      allowedOrigins.add(`http://${host}`);
      allowedOrigins.add(`https://${host}`);
    }
    const publicBase = (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
    if (publicBase) allowedOrigins.add(publicBase);
    if (!allowedOrigins.has(origin)) {
      return Response.json({ ok: false, error: "FORBIDDEN" }, { status: 403 });
    }
  }

  const user = await getSessionUser();
  if (!user || user.role !== "MEMBER" || !user.memberId) {
    return Response.json({ ok: false, error: "UNAUTHORIZED" }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ ok: false, error: "BAD_INPUT" }, { status: 400 });
  }
  const input = payload as { orderId?: unknown; units?: unknown; clientId?: unknown };
  const orderId = typeof input.orderId === "string" ? input.orderId : "";
  const clientId = typeof input.clientId === "string" ? input.clientId : "";
  const units = typeof input.units === "number" ? input.units : 0;
  if (!orderId || orderId.length > 64 || !clientId || clientId.length > 128) {
    return Response.json({ ok: false, error: "BAD_INPUT" }, { status: 400 });
  }

  try {
    await recordTaskUpdate({ memberId: user.memberId, orderId, units, clientId }, user);
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ ok: false, error: errorCode(error) }, { status: 422 });
  }
}
