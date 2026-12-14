import { z } from "zod";
import { hasSmsGate, sendViaSmsGate } from "@/integrations/smsgate";
import { parseJsonBody, requireApiUser } from "@/lib/api-auth";
import { computeSmsSegments } from "@/lib/sms-segments";

const SendSmsSchema = z
  .object({
    phone: z.string().trim().optional(),
    phones: z.array(z.string().trim().min(1)).optional(),
    message: z.string().trim().min(1, "message is required"),
    simNumber: z.number().int().positive().optional(),
  })
  .refine((data) => Boolean(data.phone) || Boolean(data.phones && data.phones.length > 0), {
    message: "At least one recipient phone is required",
  });

/**
 * POST /api/send-sms
 * Accepts `{ phone, message }` or `{ phones, message }` and forwards to the
 * configured Android SMSGate server, returning per-recipient delivery status
 * and SMS segment/Unicode/DLT metadata.
 */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser(["LEADER", "OPS"]);
  if (auth.error) return auth.error;

  const bodyResult = await parseJsonBody(request);
  if (bodyResult.error) return bodyResult.error;
  const raw = bodyResult.data;

  const parsed = SendSmsSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" },
      { status: 400 },
    );
  }

  if (!hasSmsGate()) {
    return Response.json(
      { ok: false, error: "SMS_GATEWAY_URL, SMS_GATEWAY_USER, or SMS_GATEWAY_PASS is not set" },
      { status: 500 },
    );
  }

  const recipients = Array.from(
    new Set([
      ...(parsed.data.phone ? [parsed.data.phone] : []),
      ...(parsed.data.phones ?? []),
    ]),
  );

  const segmentInfo = computeSmsSegments(parsed.data.message);
  const templateConfigured = Boolean((process.env.SMS_TEMPLATE_ID ?? "").trim());
  const dltNotice =
    !templateConfigured
      ? "SMS_TEMPLATE_ID is blank (fine for Android SMSGate SIM; commercial DLT routes require a registered DLT template ID)."
      : null;

  const results: { phone: string; ok: boolean; gatewayStatus?: number; error?: string }[] = [];
  for (const phone of recipients) {
    try {
      const res = await sendViaSmsGate({
        phone,
        message: parsed.data.message,
        simNumber: parsed.data.simNumber,
      });
      results.push({ phone, ok: true, gatewayStatus: res.status });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Failed to send SMS";
      const isDlt = /dlt|template|1007|entity/i.test(msg);
      results.push({
        phone,
        ok: false,
        error: isDlt ? `${msg} (Check DLT template registration / SMS_TEMPLATE_ID)` : msg,
      });
    }
  }

  const anyOk = results.some((r) => r.ok);
  const allOk = results.every((r) => r.ok);

  if (!anyOk) {
    return Response.json(
      {
        ok: false,
        error: results[0]?.error ?? "Failed to send SMS",
        results,
        segmentInfo,
        dltNotice,
      },
      { status: 502 },
    );
  }

  return Response.json({
    ok: true,
    allOk,
    gatewayStatus: results.find((r) => r.ok)?.gatewayStatus ?? 202,
    results,
    segmentInfo,
    dltNotice,
  });
}
