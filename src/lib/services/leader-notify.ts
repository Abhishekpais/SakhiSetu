import { db } from "@/lib/db";
import { toE164 } from "@/lib/phone";
import { hasSmsGate, sendViaSmsGate } from "@/integrations/smsgate";
import type { IvrLocale } from "@/integrations/frejun";
import { initiateSelfHostedIvrCall } from "@/integrations/selfhosted-ivr";

const PROMPT_SUFFIX: Record<IvrLocale, string> = {
  en: "Press 1 to confirm, press 2 to decline.",
  hi: "पुष्टि करने के लिए 1 दबाएं, अस्वीकार करने के लिए 2 दबाएं।",
  kn: "ದೃಢೀಕರಿಸಲು 1 ಒತ್ತಿರಿ, ನಿರಾಕರಿಸಲು 2 ಒತ್ತಿರಿ.",
};

/**
 * Sends an SMS (via Android SMSGate) and places an interactive IVR call
 * (via FreJun Teler) to the SHG leader's registered mobile number.
 * Best-effort: never throws into the caller's DB transaction path.
 */
export async function notifyLeaderSmsAndIvr(input: {
  shgId: string;
  recordType: string;
  recordId: string;
  commentText: string;
  locale?: IvrLocale;
}): Promise<void> {
  if (process.env.NODE_ENV === "test") return;

  const commentText = input.commentText.trim();
  if (!commentText) return;

  try {
    const leader = await db.user.findFirst({
      where: { role: "LEADER", member: { shgId: input.shgId, active: true } },
      select: { id: true, phone: true, member: { select: { phone: true } } },
    });
    const rawPhone = leader?.phone ?? leader?.member?.phone ?? "";
    if (!rawPhone) return;

    const phone = toE164(rawPhone);
    const locale: IvrLocale =
      input.locale === "hi" || input.locale === "kn" ? input.locale : "en";
    const promptText = `${commentText}. ${PROMPT_SUFFIX[locale]}`;

    const tasks: Promise<unknown>[] = [];

    if (hasSmsGate()) {
      tasks.push(
        sendViaSmsGate({ phone, message: commentText }).catch((err) => {
          console.warn("[LEADER NOTIFY] SMS failed:", err instanceof Error ? err.message : err);
        }),
      );
    }

    tasks.push(
      initiateSelfHostedIvrCall({
        phone,
        promptText,
        locale,
        orderId: input.recordType === "order" ? input.recordId : undefined,
      }).catch((err) => {
        console.warn("[LEADER NOTIFY] Self-hosted IVR call failed:", err instanceof Error ? err.message : err);
      }),
    );

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
      await db.auditLog
        .create({
          data: {
            actorRole: "SYSTEM",
            action: "LEADER_NOTIFIED",
            target: input.recordType,
            targetId: input.recordId,
            meta: JSON.stringify({
              shgId: input.shgId,
              sms: hasSmsGate(),
              ivr: true,
              locale,
            }),
          },
        })
        .catch(() => {});
    }
  } catch (error) {
    console.warn("[LEADER NOTIFY] error:", error instanceof Error ? error.message : error);
  }
}
