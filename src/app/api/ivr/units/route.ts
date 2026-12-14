import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { recordTaskUpdate } from "@/lib/services/orders";
import type { AuthUser } from "@/lib/session";

function last10(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-10);
}

/**
 * POST /api/ivr/units
 * Records completed production units collected during an IVR call (keypad DTMF
 * `Digits` or `units`), attributes them to the matching member by `callerPhone`,
 * and updates the member list / order production totals.
 */
export async function POST(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const wantsXml =
    url.searchParams.get("format") === "xml" ||
    (request.headers.get("accept") ?? "").includes("text/xml");

  let orderId = url.searchParams.get("orderId") ?? "";
  let callerPhone = url.searchParams.get("callerPhone") ?? "";
  let callId = url.searchParams.get("callId") ?? `ivr-units-${Date.now()}`;
  let unitsRaw = "";

  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as Record<string, unknown>;
      orderId = String(body.orderId ?? orderId);
      callerPhone = String(body.callerPhone ?? body.From ?? body.phone ?? callerPhone);
      callId = String(body.callId ?? body.CallSid ?? body.call_id ?? callId);
      unitsRaw = String(body.units ?? body.Digits ?? body.digit ?? "");
    } else {
      const params = new URLSearchParams(await request.text());
      orderId = params.get("orderId") ?? orderId;
      callerPhone = params.get("callerPhone") ?? params.get("From") ?? params.get("phone") ?? callerPhone;
      callId = params.get("callId") ?? params.get("CallSid") ?? params.get("call_id") ?? callId;
      unitsRaw = params.get("units") ?? params.get("Digits") ?? params.get("digit") ?? "";
    }
  } catch {
    return Response.json({ ok: false, error: "Invalid request payload" }, { status: 400 });
  }

  const units = Number.parseInt(unitsRaw.replace(/\D/g, ""), 10);
  const phone10 = last10(callerPhone);
  if (!phone10 || !Number.isInteger(units) || units <= 0) {
    if (wantsXml) {
      return new Response(
        `<Response><Say>Invalid unit count received. Goodbye.</Say><Hangup/></Response>`,
        { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } },
      );
    }
    return Response.json({ ok: false, error: "Valid callerPhone and positive units are required" }, { status: 400 });
  }

  const members = await db.member.findMany({
    where: { active: true },
    include: { user: { select: { id: true, role: true, loginId: true } } },
  });
  const member = members.find((m) => last10(m.phone) === phone10);
  if (!member) {
    return Response.json({ ok: false, error: "Member not found for phone number" }, { status: 404 });
  }

  const allocation = await db.allocation.findFirst({
    where: {
      memberId: member.id,
      ...(orderId ? { orderId } : { order: { status: "IN_PRODUCTION" } }),
    },
    include: { order: { select: { id: true, code: true, unitLabel: true } } },
    orderBy: { createdAt: "desc" },
  });
  if (!allocation) {
    return Response.json(
      { ok: false, error: `No active production allocation found for ${member.name}` },
      { status: 422 },
    );
  }

  const actor: AuthUser = {
    id: member.user.id,
    role: member.user.role as AuthUser["role"],
    loginId: member.user.loginId,
    displayName: member.name,
    shgId: member.shgId,
    memberId: member.id,
    buyerId: undefined,
    mustChangePin: false,
  };

  try {
    await recordTaskUpdate(
      {
        memberId: member.id,
        orderId: allocation.orderId,
        units,
        clientId: `ivr-units-${callId}-${member.id}-${units}`,
        note: "Collected via IVR call keypad",
      },
      actor,
    );

    upsertIvrStatus({
      id: callId,
      phone: callerPhone || member.phone,
      locale: "en",
      orderId: allocation.orderId,
      stage: "Key pressed",
      digit: String(units),
    });

    revalidatePath("/leader/members");
    revalidatePath(`/leader/orders/${allocation.orderId}`);
    revalidatePath("/member");
    revalidatePath("/member/tasks");

    if (wantsXml) {
      return new Response(
        `<Response><Say>Thank you ${member.name}. Recorded ${units} ${allocation.order.unitLabel} for order ${allocation.order.code}.</Say><Hangup/></Response>`,
        { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } },
      );
    }

    return Response.json({
      ok: true,
      memberName: member.name,
      orderCode: allocation.order.code,
      units,
      unitLabel: allocation.order.unitLabel,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not record units";
    return Response.json({ ok: false, error: message }, { status: 422 });
  }
}
