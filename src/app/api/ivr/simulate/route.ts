import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getPublicBaseUrl } from "@/integrations/frejun";
import { upsertIvrStatus } from "@/lib/ivr/status";
import {
  buildOrderedIvrScript,
  buildPromptGatherXml,
  buildVoteResultXml,
} from "@/lib/ivr/xml";
import { saveIvrVote } from "@/lib/services/ivr-votes";

const SimSchema = z.object({
  message: z.string().trim().min(1).default("Please confirm your vote for ORD-1002."),
  locale: z.enum(["en", "hi", "kn"]).default("en"),
  digit: z.enum(["1", "2", "3", "4", "5"]).default("1"),
  orderId: z.string().trim().optional(),
  callerPhone: z.string().trim().optional(),
});

/**
 * POST /api/ivr/simulate
 * Simulates the full IVR XML flow without placing a real call and returns the
 * generated XML for each step (initial prompt, invalid retry, valid vote, goodbye).
 */
export async function POST(request: Request): Promise<Response> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    raw = {};
  }
  const parsed = SimSchema.safeParse(raw);
  const data = parsed.success
    ? parsed.data
    : { message: "Please confirm your vote for ORD-1002.", locale: "en" as const, digit: "1" as const };

  const baseUrl = getPublicBaseUrl() || new URL(request.url).origin;
  const actionUrl = `${baseUrl}/api/ivr/vote?format=xml&locale=${data.locale}`;

  const steps = [
    {
      step: "1. Call Answered -> Greeting + Message + Gather DTMF",
      xml: buildPromptGatherXml({
        actionUrl: `${actionUrl}&retry=0`,
        message: data.message,
        locale: data.locale,
        retryCount: 0,
        timeoutFallbackUrl: `${baseUrl}/api/ivr/flow?format=xml&retry=1`,
      }),
    },
    {
      step: "2. Invalid / No Input -> Retry 1 (max 2)",
      xml: buildVoteResultXml({
        digit: "9",
        locale: data.locale,
        retryCount: 0,
        actionUrl: `${actionUrl}&retry=1`,
        message: data.message,
      }),
    },
    {
      step: `3. Valid Key (${data.digit}) -> Record Vote + Confirm + Hangup`,
      xml: buildVoteResultXml({
        digit: data.digit,
        locale: data.locale,
        retryCount: 0,
        actionUrl,
        message: data.message,
      }),
    },
    {
      step: "4. Max Retries Reached (2) -> Polite Goodbye + Hangup",
      xml: buildVoteResultXml({
        digit: null,
        locale: data.locale,
        retryCount: 2,
        actionUrl,
        message: data.message,
      }),
    },
  ];

  let voteResult: Awaited<ReturnType<typeof saveIvrVote>> | null = null;
  if ("orderId" in data && data.orderId && (data.digit === "1" || data.digit === "2")) {
    const callerPhone = ("callerPhone" in data && data.callerPhone) || "+919000000001";
    const callId = `sim-${Date.now()}`;
    try {
      voteResult = await saveIvrVote({
        orderId: data.orderId,
        callerPhone,
        callId,
        digit: data.digit,
      });
      upsertIvrStatus({
        id: callId,
        phone: callerPhone,
        locale: data.locale,
        orderId: data.orderId,
        stage: "Key pressed",
        digit: data.digit,
      });
      try {
        revalidatePath(`/leader/orders/${data.orderId}`);
        revalidatePath("/leader/orders");
        revalidatePath("/leader/messages");
        revalidatePath("/member/vote");
      } catch {
        // ignore outside Next.js request context
      }
    } catch (error) {
      console.error("[IVR SIMULATE VOTE ERROR]", error);
    }
  }

  console.log("[IVR SIMULATE]", { locale: data.locale, script: buildOrderedIvrScript(data.message, data.locale), voteResult });

  return Response.json({
    ok: true,
    locale: data.locale,
    orderedScript: buildOrderedIvrScript(data.message, data.locale),
    voteResult,
    steps,
  });
}
