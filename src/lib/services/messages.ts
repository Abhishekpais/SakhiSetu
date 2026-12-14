import { audit } from "../audit";
import { db } from "../db";
import type { AuthUser } from "../session";
import { hasSmsGate, smsGateSms } from "@/integrations/smsgate";
import { twilioSms } from "@/integrations/twilio";

const MAX_BODY = 480;

/**
 * Leader -> members SMS. Recipients must be active members of the leader's own
 * SHG, so a forged member id cannot reach another group. The text is not written
 * to the audit log; only counts and length are recorded.
 */
export async function sendMemberMessages(input: {
  actor: AuthUser;
  memberIds: string[];
  body: string;
}): Promise<{ sent: number; failed: number; total: number }> {
  if (input.actor.role !== "LEADER" || !input.actor.shgId) throw new Error("NOT_FOUND");

  const body = input.body.trim();
  if (!body) throw new Error("MESSAGE_REQUIRED");
  if (body.length > MAX_BODY) throw new Error("MESSAGE_TOO_LONG");

  const ids = [...new Set(input.memberIds.filter(Boolean))];
  if (ids.length === 0) throw new Error("NO_MEMBERS");

  const members = await db.member.findMany({
    where: { id: { in: ids }, shgId: input.actor.shgId, active: true },
    select: { id: true, phone: true },
  });
  if (members.length !== ids.length) throw new Error("NOT_FOUND");
  if (members.some((member) => !member.phone)) throw new Error("PHONE_MISSING");

  const provider = hasSmsGate() ? smsGateSms() : twilioSms();
  const results = await Promise.allSettled(
    members.map((member) => provider.sendSms({ to: member.phone, body })),
  );
  const sent = results.filter((result) => result.status === "fulfilled").length;
  const failed = results.length - sent;

  await audit(input.actor, "SMS_SENT", "shg", input.actor.shgId, {
    total: members.length,
    sent,
    failed,
    chars: body.length,
    provider: provider.mode,
  });

  if (sent === 0) throw new Error("SMS_FAILED");
  return { sent, failed, total: members.length };
}
