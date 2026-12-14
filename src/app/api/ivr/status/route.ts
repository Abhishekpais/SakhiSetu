import { listIvrStatuses } from "@/lib/ivr/status";

/**
 * GET /api/ivr/status
 * Returns recent per-recipient IVR call statuses (Queued, Ringing, Answered,
 * Message played, Key pressed, Failed).
 */
export async function GET(): Promise<Response> {
  return Response.json({ ok: true, statuses: listIvrStatuses() });
}
