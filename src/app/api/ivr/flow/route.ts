import {
  generatePromptWav,
  getCallContextByCallId,
  getPublicBaseUrl,
  getWebSocketUrl,
} from "@/integrations/frejun";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { buildOrderedIvrScript, buildPromptGatherXml } from "@/lib/ivr/xml";

async function buildFlowResponse(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const accept = request.headers.get("accept") ?? "";
  const format = url.searchParams.get("format");
  const mode = url.searchParams.get("mode") ?? process.env.IVR_MODE ?? "stream";
  const retryCount = Math.max(0, Number(url.searchParams.get("retry") ?? "0") || 0);
  const callId = url.searchParams.get("callId");
  const wantsXml = format === "xml" || accept.includes("text/xml") || mode === "xml";

  const ctx = await getCallContextByCallId(callId);
  if (callId || ctx.callerPhone) {
    upsertIvrStatus({
      id: callId ?? `call-${ctx.callerPhone ?? "latest"}`,
      phone: ctx.callerPhone ?? "unknown",
      locale: ctx.locale,
      orderId: ctx.orderId,
      stage: "Answered",
    });
  }

  if (wantsXml) {
    const baseUrl = getPublicBaseUrl() || url.origin;
    const wav = await generatePromptWav(ctx.promptText, ctx.locale);
    const audioUrl = wav.source === "sarvam" ? `${baseUrl}/audio/${wav.filename}` : null;
    const actionParams = new URLSearchParams({
      format: "xml",
      locale: ctx.locale,
      retry: String(retryCount),
      ...(ctx.orderId ? { orderId: ctx.orderId } : {}),
      ...(ctx.callerPhone ? { callerPhone: ctx.callerPhone } : {}),
      ...(callId ? { callId } : {}),
    });
    const timeoutParams = new URLSearchParams({
      format: "xml",
      retry: String(retryCount + 1),
      ...(callId ? { callId } : {}),
    });
    const actionEndpoint = ctx.mode === "units" ? "/api/ivr/units" : "/api/ivr/vote";
    const xml = buildPromptGatherXml({
      actionUrl: `${baseUrl}${actionEndpoint}?${actionParams.toString()}`,
      message: ctx.promptText,
      locale: ctx.locale,
      mode: ctx.mode ?? "vote",
      audioUrl,
      retryCount,
      timeoutFallbackUrl: `${baseUrl}/api/ivr/flow?${timeoutParams.toString()}`,
    });
    console.log("[IVR FLOW XML]", xml);
    return new Response(xml, {
      status: 200,
      headers: { "Content-Type": "text/xml; charset=utf-8" },
    });
  }

  if (mode === "play") {
    const { filename, source } = await generatePromptWav(ctx.promptText, ctx.locale);
    const baseUrl = getPublicBaseUrl() || url.origin;
    const payload = {
      action: "play",
      media_url: `${baseUrl}/audio/${filename}`,
      script: buildOrderedIvrScript(ctx.promptText, ctx.locale),
      source,
    };
    console.log("[IVR FLOW PLAY]", payload);
    return Response.json(payload, { status: 200 });
  }

  const wsUrl = getWebSocketUrl() || `${url.origin.replace(/^http/i, "ws")}/ws/ivr`;
  const payload = {
    action: "stream",
    ws_url: wsUrl,
    sample_rate: "8k",
  };
  console.log("[IVR FLOW STREAM]", payload);
  return Response.json(payload, { status: 200 });
}

/**
 * POST /api/ivr/flow
 * Returns FreJun `stream`/`play` JSON or TwiML/ExoML `<Response><Gather>` XML when `?format=xml`.
 */
export async function POST(request: Request): Promise<Response> {
  return buildFlowResponse(request);
}

export async function GET(request: Request): Promise<Response> {
  return buildFlowResponse(request);
}
