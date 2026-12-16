import { z } from "zod";
import { hasFrejun, initiateFrejunCall } from "@/integrations/frejun";
import { initiateSelfHostedIvrCall } from "@/integrations/selfhosted-ivr";
import { parseJsonBody, requireApiUser } from "@/lib/api-auth";

const CallSchema = z.object({
  phone: z.string().trim().min(1, "phone is required"),
  promptText: z.string().trim().optional(),
  commentText: z.string().trim().optional(),
  orderId: z.string().trim().optional(),
  locale: z.enum(["en", "hi", "kn"]).optional(),
  mode: z.enum(["vote", "sample_vote", "units", "sample_units"]).optional(),
});

/**
 * POST /api/ivr/call
 * Initiates an outbound IVR call via FreJun Teler (integrated with Sakhi Voice STT agent)
 * when configured, falling back to the self-hosted LiveKit + FreeSWITCH adapter.
 */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser(["LEADER", "OPS"]);
  if (auth.error) return auth.error;

  const bodyResult = await parseJsonBody(request);
  if (bodyResult.error) return bodyResult.error;
  const raw = bodyResult.data;

  const parsed = CallSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }

  const normalizedMode: "vote" | "units" | undefined =
    parsed.data.mode === "sample_units" || parsed.data.mode === "units"
      ? "units"
      : parsed.data.mode === "sample_vote" || parsed.data.mode === "vote"
        ? "vote"
        : undefined;

  try {
    if (hasFrejun()) {
      const result = await initiateFrejunCall({ ...parsed.data, mode: normalizedMode });
      return Response.json({ ok: true, mode: "frejun-voice-agent", gatewayStatus: result.status, result: result.data });
    }
    const result = await initiateSelfHostedIvrCall(parsed.data);
    return Response.json({ ok: true, mode: result.mode, gatewayStatus: result.status, result: result.data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to initiate IVR call";
    return Response.json({ ok: false, error: message }, { status: 502 });
  }
}
