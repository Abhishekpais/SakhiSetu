import { revalidatePath } from "next/cache";
import { getCallContextByCallId, getPublicBaseUrl } from "@/integrations/frejun";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { buildVoteResultXml, type IvrXmlLocale } from "@/lib/ivr/xml";
import { mapDtmfToAnswer, saveIvrVote } from "@/lib/services/ivr-votes";

type VoteInput = {
  orderId: string;
  callerPhone: string;
  callId: string;
  digit: string;
};

function normalizeSpeechOrDigit(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (!s) return "";
  if (s === "1" || s === "2") return s;
  if (/\b(yes|agree|confirm|haan|ha)\b|हाँ|ಹೌದು/.test(s)) return "1";
  if (/\b(no|reject|decline|nahin|nahi)\b|नहीं|ಇಲ್ಲ/.test(s)) return "2";
  return raw.trim();
}

async function parseVoteRequest(request: Request, url: URL): Promise<VoteInput> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = (await request.json()) as Record<string, unknown>;
    return {
      orderId: String(body.orderId ?? url.searchParams.get("orderId") ?? ""),
      callerPhone: String(body.callerPhone ?? body.From ?? body.phone ?? url.searchParams.get("callerPhone") ?? ""),
      callId: String(body.callId ?? body.CallSid ?? body.call_id ?? url.searchParams.get("callId") ?? "unknown"),
      digit: normalizeSpeechOrDigit(String(body.Digits ?? body.digit ?? body.dtmf ?? body.SpeechResult ?? body.speech ?? "")),
    };
  }

  const raw = await request.text();
  const params = new URLSearchParams(raw);
  return {
    orderId: params.get("orderId") ?? url.searchParams.get("orderId") ?? "",
    callerPhone: params.get("callerPhone") ?? params.get("From") ?? params.get("phone") ?? url.searchParams.get("callerPhone") ?? "",
    callId: params.get("callId") ?? params.get("CallSid") ?? params.get("call_id") ?? url.searchParams.get("callId") ?? "unknown",
    digit: normalizeSpeechOrDigit(
      params.get("Digits") ?? params.get("digit") ?? params.get("dtmf") ?? params.get("SpeechResult") ?? params.get("speech") ?? "",
    ),
  };
}

/**
 * POST /api/ivr/vote
 * Accepts `Digits` (`1` = YES, `2` = NO), `orderId`, `callerPhone`, `callId`
 * (JSON or form-urlencoded), persists the vote, and returns JSON or TwiML XML (`?format=xml`).
 */
export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const wantsXml =
    url.searchParams.get("format") === "xml" ||
    (request.headers.get("accept") ?? "").includes("text/xml");
  const retryCount = Math.max(0, Number(url.searchParams.get("retry") ?? "0") || 0);
  const localeParam = url.searchParams.get("locale");
  const locale: IvrXmlLocale =
    localeParam === "hi" || localeParam === "kn" ? localeParam : "en";

  let input: VoteInput;
  try {
    input = await parseVoteRequest(request, url);
  } catch {
    if (wantsXml) {
      const ctx = await getCallContextByCallId(null);
      const xml = buildVoteResultXml({
        digit: null,
        locale,
        retryCount,
        actionUrl: url.toString(),
        message: ctx.promptText,
      });
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    return Response.json(
      { ok: false, message: "We did not receive a valid input." },
      { status: 400 },
    );
  }

  console.log("[IVR VOTE] digit received:", {
    orderId: input.orderId,
    callerPhone: input.callerPhone,
    callId: input.callId,
    digit: input.digit,
  });

  const cleanDigit = input.digit.trim();
  if (cleanDigit === "3" || cleanDigit === "4" || cleanDigit === "5") {
    const actionName =
      cleanDigit === "3" ? "ORDER_DETAILS" : cleanDigit === "4" ? "MORE_TIME" : "REPEAT_MENU";
    upsertIvrStatus({
      id: input.callId || `vote-${input.callerPhone}`,
      phone: input.callerPhone || "unknown",
      locale,
      orderId: input.orderId,
      stage: "Key pressed",
      digit: cleanDigit,
    });
    if (wantsXml) {
      const ctx = await getCallContextByCallId(input.callId);
      const baseUrl = getPublicBaseUrl() || url.origin;
      const xml = buildVoteResultXml({
        digit: null,
        locale,
        retryCount: 0,
        actionUrl: `${baseUrl}/api/ivr/vote?${url.searchParams.toString()}`,
        message: ctx.promptText,
      });
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    return Response.json({
      ok: true,
      action: actionName,
      digit: cleanDigit,
      message:
        cleanDigit === "3"
          ? "Replaying order details."
          : cleanDigit === "4"
            ? "More time requested; vote remains open."
            : "Repeating menu options.",
    });
  }

  const answer = mapDtmfToAnswer(input.digit);
  if (!answer) {
    if (wantsXml) {
      const ctx = await getCallContextByCallId(input.callId);
      const baseUrl = getPublicBaseUrl() || url.origin;
      const nextParams = new URLSearchParams(url.searchParams);
      nextParams.set("retry", String(retryCount + 1));
      const xml = buildVoteResultXml({
        digit: null,
        locale,
        retryCount,
        actionUrl: `${baseUrl}/api/ivr/vote?${nextParams.toString()}`,
        message: ctx.promptText,
      });
      console.log("[IVR VOTE XML RETRY]", xml);
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    return Response.json(
      {
        ok: false,
        retry: true,
        message: "We did not receive a valid input.",
      },
      { status: 400 },
    );
  }

  try {
    if (!input.orderId || !input.callerPhone) {
      const ctx = await getCallContextByCallId(input.callId);
      if (!input.orderId && ctx.orderId) input.orderId = ctx.orderId;
      if (!input.callerPhone && ctx.callerPhone) input.callerPhone = ctx.callerPhone;
    }
    const saved = await saveIvrVote(input);
    console.log("[IVR VOTE] saved:", saved);
    try {
      revalidatePath(`/leader/orders/${saved.orderId}`);
      revalidatePath("/leader/orders");
      revalidatePath("/leader/messages");
      revalidatePath("/member/vote");
    } catch {
      // ignore outside Next.js request context (e.g. unit tests)
    }
    upsertIvrStatus({
      id: input.callId || `vote-${input.callerPhone}`,
      phone: input.callerPhone || "unknown",
      locale,
      orderId: input.orderId,
      stage: "Key pressed",
      digit: input.digit,
    });
    if (wantsXml) {
      const xml = buildVoteResultXml({
        digit: input.digit,
        locale,
        retryCount,
        actionUrl: url.toString(),
        message: "",
      });
      console.log("[IVR VOTE XML CONFIRMED]", xml);
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    return Response.json({
      ok: true,
      message: "Thank you, your response has been recorded.",
      vote: saved,
    });
  } catch (error) {
    console.error("[IVR VOTE] error:", error);
    const code = error instanceof Error ? error.message : "UNKNOWN";
    if (wantsXml) {
      const xml = buildVoteResultXml({
        digit: input.digit,
        locale,
        retryCount,
        actionUrl: url.toString(),
        message: "",
      });
      return new Response(xml, { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } });
    }
    const status = code === "ORDER_NOT_FOUND" || code === "MISSING_VOTE_CONTEXT" ? 400 : 500;
    return Response.json(
      {
        ok: false,
        message: "Sorry, something went wrong.",
        error: code,
      },
      { status },
    );
  }
}
