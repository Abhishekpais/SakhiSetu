import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { recordTaskUpdate } from "@/lib/services/orders";
import { recordSampleTaskProgress } from "@/lib/services/order-workflow";
import { sendMemberMessages } from "@/lib/services/messages";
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
  let mode = url.searchParams.get("mode") ?? "bulk";
  let callStatus = url.searchParams.get("callStatus") ?? "";
  let unitsRaw = "";

  const contentType = request.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("application/json")) {
      const body = (await request.json()) as Record<string, unknown>;
      orderId = String(body.orderId ?? orderId);
      callerPhone = String(body.callerPhone ?? body.From ?? body.phone ?? callerPhone);
      callId = String(body.callId ?? body.CallSid ?? body.call_id ?? callId);
      mode = String(body.mode ?? mode);
      callStatus = String(body.callStatus ?? body.CallStatus ?? callStatus);
      unitsRaw = String(body.units ?? body.Digits ?? body.digit ?? "");
    } else {
      const params = new URLSearchParams(await request.text());
      orderId = params.get("orderId") ?? orderId;
      callerPhone = params.get("callerPhone") ?? params.get("From") ?? params.get("phone") ?? callerPhone;
      callId = params.get("callId") ?? params.get("CallSid") ?? params.get("call_id") ?? callId;
      mode = params.get("mode") ?? mode;
      callStatus = params.get("callStatus") ?? params.get("CallStatus") ?? callStatus;
      unitsRaw = params.get("units") ?? params.get("Digits") ?? params.get("digit") ?? "";
    }
  } catch {
    return Response.json({ ok: false, error: "Invalid request payload" }, { status: 400 });
  }

  const phone10 = last10(callerPhone);
  const members = phone10
    ? await db.member.findMany({
        where: { active: true },
        include: { user: { select: { id: true, role: true, loginId: true } } },
      })
    : [];
  const member = members.find((m) => last10(m.phone) === phone10);

  // Handle IVR call failure / unanswered -> trigger SMS fallback for sample tasks
  if (mode === "sample" && ["failed", "no-answer", "busy"].includes(callStatus.toLowerCase()) && member) {
    const sampleTask = await db.sampleTask.findFirst({
      where: { memberId: member.id, ...(orderId ? { orderId } : {}) },
      include: { order: { select: { id: true, code: true, title: true, unitLabel: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (sampleTask) {
      const statusLabel = callStatus.toLowerCase() === "no-answer" ? "NO_ANSWER" : "FAILED";
      const actor: AuthUser = {
        id: member.user.id,
        role: "LEADER",
        loginId: member.user.loginId,
        displayName: "SakhiSetu IVR Fallback",
        shgId: member.shgId,
        memberId: member.id,
        buyerId: undefined,
        mustChangePin: false,
      };
      try {
        await sendMemberMessages({
          actor,
          memberIds: [member.id],
          body: `SakhiSetu Sample Reminder: ${sampleTask.order.title} (${sampleTask.order.code}). Assigned ${sampleTask.assignedUnits} sample ${sampleTask.order.unitLabel}. Please update completed units in SakhiSetu.`,
        });
      } catch {
        // Non-fatal if SMS gateway unconfigured
      }
      await db.sampleTask.update({
        where: { id: sampleTask.id },
        data: { ivrCallStatus: statusLabel, smsFallbackSent: true },
      });
      revalidatePath(`/leader/orders/${sampleTask.orderId}`);
      return Response.json({ ok: true, fallback: "SMS_SENT", ivrCallStatus: statusLabel });
    }
  }

  const trimmedUnits = unitsRaw.trim();
  if (trimmedUnits.startsWith("-")) {
    return Response.json({ ok: false, error: "Negative units are not allowed" }, { status: 400 });
  }
  const units = Number.parseInt(trimmedUnits.replace(/\D/g, ""), 10);
  if (!phone10 || !Number.isInteger(units) || units <= 0) {
    if (wantsXml) {
      return new Response(
        `<Response><Say>Invalid unit count received. Goodbye.</Say><Hangup/></Response>`,
        { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } },
      );
    }
    return Response.json({ ok: false, error: "Valid callerPhone and positive units are required" }, { status: 400 });
  }

  if (!member) {
    return Response.json({ ok: false, error: "Member not found for phone number" }, { status: 404 });
  }

  if (mode === "sample") {
    const sampleTask = await db.sampleTask.findFirst({
      where: { memberId: member.id, ...(orderId ? { orderId } : {}) },
      include: { order: { select: { id: true, code: true, unitLabel: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (!sampleTask) {
      return Response.json(
        { ok: false, error: `No active sample task found for ${member.name}` },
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
      const updated = await recordSampleTaskProgress(
        {
          orderId: sampleTask.orderId,
          memberId: member.id,
          completedUnits: units,
          viaIvr: true,
        },
        actor,
      );
      revalidatePath(`/leader/orders/${sampleTask.orderId}`);
      revalidatePath("/member");
      if (wantsXml) {
        return new Response(
          `<Response><Say>Thank you ${member.name}. Recorded ${units} sample ${sampleTask.order.unitLabel} for order ${sampleTask.order.code}.</Say><Hangup/></Response>`,
          { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" } },
        );
      }
      return Response.json({
        ok: true,
        mode: "sample",
        memberName: member.name,
        orderCode: sampleTask.order.code,
        completedUnits: updated.completedUnits,
        assignedUnits: updated.assignedUnits,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not record sample units";
      return Response.json({ ok: false, error: message }, { status: 422 });
    }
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
