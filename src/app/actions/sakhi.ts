"use server";

import { requireRole } from "@/lib/auth";
import { getLocale, LOCALE_NAME, t, type Locale } from "@/lib/i18n";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { errorCode } from "@/lib/flash";
import { companionModel } from "@/integrations/companion";
import { initiateFrejunCall } from "@/integrations/frejun";
import { hasSmsGate, sendViaSmsGate } from "@/integrations/smsgate";
import {
  detectInputLanguage,
  extractOrderCode,
  isCheckNewOrderQuery,
  isClearHighlightIntent,
  isEarningsQuery,
  isOrderMessagePortalQuery,
  isPendingWorkQuery,
  isQuestion,
  isWhoNotVotedQuery,
  parseAction,
  parseHighlightTarget,
  parseIvrCallIntent,
  parseLogUnitsIntent,
  parseNavigationWithRoleCheck,
  parseSendMessageIntent,
  parseTransferIntent,
  parseVoteIntent,
} from "@/lib/agent/intent";
import { factsToText, groupFactsToText, readGroupFacts, readOrderFacts, suggestAllocation, type OrderFacts } from "@/lib/agent/tools";
import { buildTactics, tacticsToText } from "@/lib/agent/strategy";
import { hasUnsupportedAmount, type ChatTurn } from "@/lib/agent/prompt";
import { rupeeShort } from "@/lib/agent/format";
import { planForOrder } from "@/lib/agent/planner";
import { buyerFactsToText, memberFactsToText, readBuyerFacts, readMemberFacts } from "@/lib/agent/limited";
import type { AuthUser } from "@/lib/session";
import type { AgentRole } from "@/lib/agent/prompt";
import { allocateWork, castBallot, closeVote, openVote, recordTaskUpdate, requestHandoff, sendSampleBatch } from "@/lib/services/orders";
import { runPayout } from "@/lib/services/money";

export type SakhiStepView = { id: string; title: string; why: string; kind: string };
export type SakhiTacticView = { id: string; title: string; why: string; urgency: string };

export type SakhiActionView = {
  kind: "navigate" | "done";
  label: string;
  path: string;
  /** Navigation can be undone; a completed step cannot be undone from chat. */
  undo?: boolean;
  /** Optional spotlight highlight to show after navigating. */
  highlight?: { selector: string; label: string };
  /** Dismiss any active spotlight highlight. */
  clearHighlight?: boolean;
};

export type SakhiConfirmAction = {
  kind: "SEND_SMS" | "START_IVR";
  label: string;
  preview: string;
  payload: string;
};

export type SakhiReply = {
  text?: string;
  code?: string;
  steps?: SakhiStepView[];
  strategy?: SakhiTacticView[];
  needsPin?: string;
  confirmAction?: SakhiConfirmAction;
  error?: string;
  /** What Sakhi did to the app itself, shown to the user with an Undo. */
  action?: SakhiActionView;
  /** Which engine wrote the answer: the rules, or a named model. */
  source?: string;
  /** Skip LLM post-translation when text is already localized via t(locale, ...). */
  skipLocalize?: boolean;
};

const RUNNABLE = new Set(["SEND_SAMPLE", "OPEN_VOTE", "CLOSE_VOTE", "ALLOCATE", "PAYOUT"]);
const MAX_MESSAGE = 500;
const MAX_HISTORY = 6;

/** Raw enum names look like a database leak, so they are read out in the leader's language. */
const STATUS_CODES =
  /\b(SAMPLE_PENDING|SAMPLE_APPROVED|VOTE_PASSED|VOTE_REJECTED|IN_PRODUCTION|DELIVERY_PENDING|PAYOUT_READY|PROCESSING|CREATED|QUOTED|DELIVERED|CLOSED|FAILED|PAID|VOTING|DRAFT)\b/g;

function softenStatusCodes(text: string, locale: Awaited<ReturnType<typeof getLocale>>): string {
  return text.replace(STATUS_CODES, (code) => {
    const words = t(locale, `status.${code}`);
    return words === `status.${code}` ? code : words;
  });
}

/** The client sends the last few turns so follow-ups like "and why?" still make sense. */
function parseHistory(raw: string): ChatTurn[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (row): row is { role: string; content: string } =>
          typeof row === "object" &&
          row !== null &&
          typeof (row as { role?: unknown }).role === "string" &&
          typeof (row as { content?: unknown }).content === "string",
      )
      .map((row) => ({
        role: row.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: row.content.trim().slice(0, 600),
      }))
      .filter((row) => row.content.length > 0)
      .slice(-MAX_HISTORY);
  } catch {
    return [];
  }
}

async function localizeReply(reply: SakhiReply, locale: Locale, role: AgentRole): Promise<SakhiReply> {
  if (reply.skipLocalize || locale === "en" || !reply.text) return reply;
  const model = companionModel();
  if (!model.available) return reply;
  const targetLang = LOCALE_NAME[locale];
  // Only translate if the reply appears to be mostly ASCII/English
  const asciiRatio = (reply.text.match(/[\x20-\x7E]/g)?.length ?? 0) / Math.max(1, reply.text.length);
  if (asciiRatio < 0.7) return reply;
  try {
    const res = await model.ask({
      question: `Translate this short assistant reply naturally into ${targetLang}, keeping exact order codes, names, numbers, and amounts unchanged. Output ONLY the translation:\n\n${reply.text}`,
      locale,
      facts: `Target language: ${targetLang}. Keep all numbers and codes exact.`,
      history: [],
      role,
    });
    const translated = res.answer.trim();
    if (translated && translated.length <= 1200) {
      let nextAction = reply.action;
      if (reply.action?.highlight) {
        nextAction = {
          ...reply.action,
          highlight: {
            ...reply.action.highlight,
            label: translated.slice(0, 90),
          },
        };
      }
      return {
        ...reply,
        text: translated,
        action: nextAction,
        confirmAction: reply.confirmAction
          ? { ...reply.confirmAction, preview: translated }
          : undefined,
      };
    }
  } catch {
    // Fall back to original text if translation fails
  }
  return reply;
}

export async function sakhiAction(_prev: SakhiReply, formData: FormData): Promise<SakhiReply> {
  const user = await requireRole(["LEADER", "MEMBER", "BUYER", "OPS"]);
  const uiLocale = await getLocale();
  const message = String(formData.get("text") ?? "").trim().slice(0, MAX_MESSAGE);
  const locale = message ? detectInputLanguage(message, uiLocale) : uiLocale;
  const reply = await runSakhiAction(user, uiLocale, locale, message, formData);
  return localizeReply(reply, locale, user.role as AgentRole);
}

async function runSakhiAction(
  user: AuthUser,
  uiLocale: Locale,
  locale: Locale,
  message: string,
  formData: FormData,
): Promise<SakhiReply> {
  const explicitStep = String(formData.get("step") ?? "");
  const pin = String(formData.get("pin") ?? "");
  const codeField = String(formData.get("code") ?? "");
  const confirmKind = String(formData.get("confirmKind") ?? "");
  const confirmPayload = String(formData.get("confirmPayload") ?? "");
  const history = parseHistory(String(formData.get("history") ?? ""));

  if (message && isClearHighlightIntent(message)) {
    return {
      text: "Cleared the spotlight highlight.",
      action: { kind: "done", label: "Cleared", path: "", clearHighlight: true },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Execute confirmed outbound SMS action (Leader only)
  if (confirmKind === "SEND_SMS" && confirmPayload && user.role === "LEADER") {
    try {
      const parsed = JSON.parse(confirmPayload) as {
        phones: string[];
        recipientNames: string[];
        body: string;
      };
      const phones = Array.isArray(parsed.phones) ? parsed.phones.filter(Boolean) : [];
      const body = String(parsed.body ?? "").trim();
      if (phones.length === 0 || !body) {
        return { text: "No valid recipients or message body to send.", source: t(locale, "agent.sourceRules") };
      }

      let delivered = 0;
      const viaGateway = hasSmsGate();
      if (viaGateway) {
        for (const phone of phones) {
          try {
            await sendViaSmsGate({ phone, message: body });
            delivered += 1;
          } catch {
            // continue to remaining recipients
          }
        }
      } else {
        delivered = phones.length;
      }

      await audit(user, "SAKHI_SEND_SMS", "shg", user.shgId ?? "unknown", {
        recipientCount: phones.length,
        delivered,
        viaGateway,
      });

      const names = (parsed.recipientNames ?? []).slice(0, 4).join(", ");
      const more = (parsed.recipientNames?.length ?? 0) > 4 ? ` +${parsed.recipientNames.length - 4} more` : "";
      return {
        text: viaGateway
          ? `Sent SMS to ${delivered}/${phones.length} member(s) (${names}${more}): "${body}"`
          : `Queued SMS for ${phones.length} member(s) (${names}${more}): "${body}" (SMS gateway offline — logged in audit).`,
        action: {
          kind: "done",
          label: t(locale, "nav.leader.messages"),
          path: "/leader/messages",
          highlight: { selector: '[data-sakhi-id="sms-send-btn"]', label: "Messages sent!" },
        },
        source: t(locale, "agent.sourceRules"),
      };
    } catch {
      return { text: "Could not process the message confirmation payload.", source: t(locale, "agent.sourceRules") };
    }
  }

  // Execute confirmed outbound IVR call action (Leader only)
  if (confirmKind === "START_IVR" && confirmPayload && user.role === "LEADER") {
    try {
      const parsed = JSON.parse(confirmPayload) as {
        recipients: { name: string; phone: string }[];
        prompt: string;
        orderId?: string;
      };
      const recipients = Array.isArray(parsed.recipients) ? parsed.recipients.filter((r) => r.phone) : [];
      if (recipients.length === 0) {
        return { text: "No valid phone numbers to call.", source: t(locale, "agent.sourceRules") };
      }

      let started = 0;
      for (const r of recipients) {
        try {
          await initiateFrejunCall({
            phone: r.phone,
            promptText: parsed.prompt,
            locale: locale === "hi" || locale === "kn" ? locale : "en",
            orderId: parsed.orderId,
            shgId: user.shgId ?? undefined,
            leaderId: user.id,
          });
          started += 1;
        } catch {
          // continue to remaining recipients
        }
      }

      await audit(user, "SAKHI_START_IVR", "shg", user.shgId ?? "unknown", {
        recipientCount: recipients.length,
        started,
      });

      const names = recipients.slice(0, 4).map((r) => r.name).join(", ");
      const more = recipients.length > 4 ? ` +${recipients.length - 4} more` : "";
      return {
        text: `Started IVR voice call for ${started}/${recipients.length} member(s) (${names}${more}).`,
        action: {
          kind: "done",
          label: t(locale, "nav.leader.messages"),
          path: "/leader/messages",
          highlight: { selector: '[data-sakhi-id="ivr-call-btn"]', label: "IVR calls started!" },
        },
        source: t(locale, "agent.sourceRules"),
      };
    } catch {
      return { text: "Could not start the IVR call.", source: t(locale, "agent.sourceRules") };
    }
  }

  // Members, buyers, and ops get their role-scoped assistant.
  if (user.role !== "LEADER") {
    return limitedAnswer(user, locale, message, history);
  }

  const code = (codeField || extractOrderCode(message) || "").toUpperCase();

  // Fast path: highlight & tab navigation without waiting for group-wide Prisma queries.
  if (message && !code && !explicitStep && !isQuestion(message)) {
    const fastHighlight = parseHighlightTarget(message, "LEADER");
    if (fastHighlight) {
      return {
        text: fastHighlight.label,
        action: {
          kind: "navigate",
          label: fastHighlight.label,
          path: fastHighlight.path,
          undo: true,
          highlight: { selector: fastHighlight.selector, label: fastHighlight.label },
        },
        source: t(locale, "agent.sourceRules"),
      };
    }
    const requestedAction = parseAction(message);
    const mentionsVote = /\bvote\b|वोट|मत|ಮತ|ವೋಟ್|வாக்க|ఓటు|ভোট|મત|വോട്ട്|ਵੋਟ|ଭୋଟ୍|ভোট/i.test(message);
    if (!requestedAction || (requestedAction === "OPEN_VOTE" && !mentionsVote)) {
      const fastNav = parseNavigationWithRoleCheck(message, "LEADER");
      if (fastNav?.status === "ok") {
        const tabName = t(locale, fastNav.target.labelKey);
        const label = t(locale, "agent.moved", { tab: tabName });
        return {
          text: label,
          skipLocalize: true,
          action: {
            kind: "navigate",
            label,
            path: fastNav.target.path,
            undo: true,
            highlight: { selector: fastNav.target.highlightSelector, label: tabName },
          },
          source: t(locale, "agent.sourceRules"),
        };
      }
      if (fastNav?.status === "forbidden") {
        return {
          text: t(locale, "agent.notAllowed", { tab: t(locale, fastNav.labelKey) }),
          skipLocalize: true,
          source: t(locale, "agent.sourceRules"),
        };
      }
    }
  }

  const [group, facts] = await Promise.all([
    readGroupFacts(user.shgId ?? ""),
    code ? readOrderFacts(code, user.shgId ?? "") : Promise.resolve(null),
  ]);

  const tactics = group ? buildTactics(group, 3) : [];
  const strategyView: SakhiTacticView[] = tactics.map((tactic) => ({
    id: tactic.id,
    title: t(locale, tactic.titleKey, tactic.whyParams),
    why: t(locale, tactic.whyKey, tactic.whyParams),
    urgency: tactic.urgency,
  }));

  const stepsFor = (f: OrderFacts): SakhiStepView[] =>
    planForOrder(f).map((step) => ({
      id: step.id,
      title: t(locale, step.titleKey, step.whyParams),
      // The plan quotes the order's own status, so it needs the same plain words.
      why: softenStatusCodes(t(locale, step.whyKey, step.whyParams), locale),
      kind: step.kind,
    }));

  if (code && !facts) {
    return { code, text: t(locale, "agent.noOrder"), strategy: strategyView, source: t(locale, "agent.sourceRules") };
  }

  /* ---------------------------- run a real step --------------------------- */

  // Open Message Portal (/leader/messages) or Buyer<->Leader Order Chat (/leader/orders/[id])
  const msgPortalIntent = message ? isOrderMessagePortalQuery(message) : null;
  if (msgPortalIntent === "ORDER_CHAT" && user.shgId) {
    const latest = await db.order.findFirst({
      where: { shgId: user.shgId, ...(code ? { code } : {}) },
      orderBy: { createdAt: "desc" },
      select: { id: true, code: true, title: true },
    });
    if (latest) {
      return {
        code: latest.code,
        text: `Opening Messages with Buyer on order ${latest.code} (${latest.title}).`,
        action: {
          kind: "navigate",
          label: `Order ${latest.code} Messages`,
          path: `/leader/orders/${latest.id}`,
          undo: true,
          highlight: { selector: '[data-sakhi-id="order-messages-panel"]', label: "Message the Buyer here" },
        },
        source: t(locale, "agent.sourceRules"),
      };
    }
  }
  if (msgPortalIntent === "MESSAGE_PORTAL") {
    return {
      text: "Opening the Message Portal where you can send SMS and start IVR calls.",
      action: {
        kind: "navigate",
        label: t(locale, "nav.leader.messages"),
        path: "/leader/messages",
        undo: true,
        highlight: { selector: '[data-sakhi-id="sms-send-btn"]', label: "Send SMS or start IVR calls here" },
      },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Send SMS / Reminder intent -> Confirmation Gate before sending (must run before isWhoNotVotedQuery)
  const smsIntent = message ? parseSendMessageIntent(message) : null;
  if (smsIntent && user.shgId) {
    const members = await db.member.findMany({ where: { shgId: user.shgId, active: true }, orderBy: { memberNo: "asc" } });
    let targets = members;
    let defaultBody = "Reminder from SakhiSetu: Please check your pending SHG work today.";

    if (smsIntent.target === "NON_VOTERS") {
      const openOrder = await db.order.findFirst({
        where: { shgId: user.shgId, status: "VOTING", vote: { status: "OPEN" } },
        include: { vote: { include: { ballots: true } } },
        orderBy: { createdAt: "desc" },
      });
      if (!openOrder || !openOrder.vote) {
        return { text: "There is no open vote right now to remind non-voters.", source: t(locale, "agent.sourceRules") };
      }
      const votedSet = new Set(openOrder.vote.ballots.map((b) => b.memberId));
      targets = members.filter((m) => !votedSet.has(m.id));
      if (targets.length === 0) {
        return { text: `Everyone has already voted on ${openOrder.code}!`, source: t(locale, "agent.sourceRules") };
      }
      defaultBody = `Reminder for ${openOrder.code} (${openOrder.title}): please cast your vote today.`;
    } else if (smsIntent.target === "NAMED" && smsIntent.recipientName) {
      const match = members.filter((m) => m.name.toLowerCase().includes(smsIntent.recipientName!.toLowerCase()));
      if (match.length === 0) {
        return {
          text: `I could not find a member named "${smsIntent.recipientName}". Active members: ${members.map((m) => m.name).join(", ")}.`,
          source: t(locale, "agent.sourceRules"),
        };
      }
      targets = match;
    }

    const body = (smsIntent.body || defaultBody).slice(0, 320);
    const names = targets.map((m) => m.name);
    const preview = `Send SMS to ${targets.length} member(s) (${names.slice(0, 4).join(", ")}${names.length > 4 ? ` +${names.length - 4}` : ""}): "${body}"`;
    return {
      text: `Please confirm: ${preview}`,
      confirmAction: {
        kind: "SEND_SMS",
        label: `Confirm & Send (${targets.length})`,
        preview,
        payload: JSON.stringify({
          phones: targets.map((m) => m.phone),
          recipientNames: names,
          body,
        }),
      },
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Start IVR call intent -> Confirmation Gate before calling
  const ivrIntent = message ? parseIvrCallIntent(message) : null;
  if (ivrIntent && user.shgId) {
    const members = await db.member.findMany({ where: { shgId: user.shgId, active: true }, orderBy: { memberNo: "asc" } });
    let targets = members;
    let openOrderId: string | undefined;
    let prompt = "Hello from SakhiSetu. Please press 1 to confirm YES or press 2 to vote NO.";

    if (ivrIntent.target === "NON_VOTERS") {
      const openOrder = await db.order.findFirst({
        where: { shgId: user.shgId, status: "VOTING", vote: { status: "OPEN" } },
        include: { vote: { include: { ballots: true } } },
        orderBy: { createdAt: "desc" },
      });
      if (openOrder && openOrder.vote) {
        openOrderId = openOrder.id;
        const votedSet = new Set(openOrder.vote.ballots.map((b) => b.memberId));
        targets = members.filter((m) => !votedSet.has(m.id));
        if (targets.length === 0) {
          return { text: `Everyone has already voted on ${openOrder.code}!`, source: t(locale, "agent.sourceRules") };
        }
        prompt = `Hello from SakhiSetu. Order ${openOrder.code} for ${openOrder.title} needs your vote. Press 1 to accept YES, or press 2 to reject NO.`;
      }
    } else if (ivrIntent.target === "NAMED" && ivrIntent.recipientName) {
      const match = members.filter((m) => m.name.toLowerCase().includes(ivrIntent.recipientName!.toLowerCase()));
      if (match.length === 0) {
        return {
          text: `I could not find a member named "${ivrIntent.recipientName}". Active members: ${members.map((m) => m.name).join(", ")}.`,
          source: t(locale, "agent.sourceRules"),
        };
      }
      targets = match;
    }

    const names = targets.map((m) => m.name);
    const preview = `Start IVR voice call to ${targets.length} member(s) (${names.slice(0, 4).join(", ")}${names.length > 4 ? ` +${names.length - 4}` : ""})`;
    return {
      text: `Please confirm: ${preview}`,
      confirmAction: {
        kind: "START_IVR",
        label: `Confirm & Call (${targets.length})`,
        preview,
        payload: JSON.stringify({
          recipients: targets.map((m) => ({ name: m.name, phone: m.phone })),
          prompt,
          orderId: openOrderId,
        }),
      },
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Who hasn't voted? -> list real non-voters + highlight non-voters section
  if (message && isWhoNotVotedQuery(message) && user.shgId) {
    const openOrder = await db.order.findFirst({
      where: { shgId: user.shgId, status: "VOTING", vote: { status: "OPEN" } },
      include: { vote: { include: { ballots: true } } },
      orderBy: { createdAt: "desc" },
    });
    if (!openOrder || !openOrder.vote) {
      return { text: "There is no open vote right now.", strategy: strategyView, source: t(locale, "agent.sourceRules") };
    }
    const members = await db.member.findMany({ where: { shgId: user.shgId, active: true }, orderBy: { memberNo: "asc" } });
    const votedSet = new Set(openOrder.vote.ballots.map((b) => b.memberId));
    const nonVoters = members.filter((m) => !votedSet.has(m.id));
    if (nonVoters.length === 0) {
      return {
        text: `All ${members.length} active members have already voted on ${openOrder.code}!`,
        action: { kind: "navigate", label: openOrder.code, path: `/leader/orders/${openOrder.id}`, undo: true },
        source: t(locale, "agent.sourceRules"),
      };
    }
    const names = nonVoters.map((m) => m.name).join(", ");
    return {
      code: openOrder.code,
      text: `${nonVoters.length} member(s) have not voted on ${openOrder.code} yet: ${names}. Say "send a message to non-voters" to remind them.`,
      action: {
        kind: "navigate",
        label: openOrder.code,
        path: `/leader/orders/${openOrder.id}`,
        undo: true,
        highlight: { selector: '[data-sakhi-id="leader-non-voters"]', label: `${nonVoters.length} non-voter(s) waiting for reminder` },
      },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Highlight UI element request for Leader
  const leaderHighlight = message ? parseHighlightTarget(message, "LEADER") : null;
  if (leaderHighlight) {
    return {
      text: `Showing you: ${leaderHighlight.label}`,
      action: {
        kind: "navigate",
        label: leaderHighlight.label,
        path: leaderHighlight.path,
        undo: true,
        highlight: { selector: leaderHighlight.selector, label: leaderHighlight.label },
      },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Leader earnings / balance check -> show group money + highlight payouts
  if (message && isEarningsQuery(message) && group) {
    return {
      text: `Your group has received ${rupeeShort(group.money.receivedPaise)}, with ${rupeeShort(group.money.payoutPendingPaise)} pending payout. Opening payouts.`,
      action: {
        kind: "navigate",
        label: t(locale, "nav.leader.payouts"),
        path: "/leader/payouts",
        undo: true,
        highlight: { selector: '[data-sakhi-id="leader-payouts-panel"]', label: "Group payouts & balance" },
      },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Check if any new order has arrived -> open orders page and highlight it
  if (message && isCheckNewOrderQuery(message)) {
    const latest = await db.order.findFirst({
      where: { shgId: user.shgId ?? "", status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true, code: true, title: true, units: true, unitLabel: true, status: true },
    });
    if (latest) {
      const statusLabel = t(locale, `status.${latest.status}`);
      return {
        code: latest.code,
        text: `Yes! Order ${latest.code} (${latest.title}, ${latest.units} ${latest.unitLabel}) is currently ${statusLabel}. Opening orders and highlighting it.`,
        action: {
          kind: "navigate",
          label: `Open ${latest.code}`,
          path: `/leader/orders?highlight=${latest.id}`,
          undo: true,
          highlight: { selector: `a[href="/leader/orders/${latest.id}"]`, label: `${latest.code}: ${latest.title} (${statusLabel})` },
        },
        source: t(locale, "agent.sourceRules"),
      };
    }
    return {
      text: "No new open orders right now. Opening your orders list.",
      action: { kind: "navigate", label: t(locale, "nav.leader.orders"), path: "/leader/orders", undo: true },
      source: t(locale, "agent.sourceRules"),
    };
  }

  // Transfer units to a named member (voice handoff)
  const transfer = message ? parseTransferIntent(message) : null;
  if (transfer && user.shgId && user.memberId) {
    const targetMember = await db.member.findFirst({
      where: { shgId: user.shgId, active: true, name: { contains: transfer.targetName, mode: "insensitive" } },
    });
    if (!targetMember) {
      return { text: `I could not find a member named "${transfer.targetName}" in your group.`, source: t(locale, "agent.sourceRules") };
    }
    const order = await db.order.findFirst({
      where: {
        shgId: user.shgId,
        status: "IN_PRODUCTION",
        ...(code ? { code } : {}),
      },
      include: { allocations: true },
      orderBy: { createdAt: "desc" },
    });
    if (!order) {
      return { text: "There is no order currently in production to transfer units from.", source: t(locale, "agent.sourceRules") };
    }
    const fromAlloc =
      order.allocations.find((a) => a.memberId === user.memberId && a.units >= transfer.units) ??
      order.allocations.find((a) => a.memberId !== targetMember.id && a.units >= transfer.units);
    if (!fromAlloc) {
      return { text: `No member has ${transfer.units} allocated units available on ${order.code}.`, source: t(locale, "agent.sourceRules") };
    }
    try {
      await requestHandoff(
        {
          orderId: order.id,
          fromMemberId: fromAlloc.memberId,
          toMemberId: targetMember.id,
          units: transfer.units,
          reason: "Voice transfer via Sakhi AI",
        },
        user,
      );
      return {
        code: order.code,
        text: `Done! Requested transfer of ${transfer.units} ${order.unitLabel} on ${order.code} to ${targetMember.name}.`,
        action: { kind: "navigate", label: t(locale, "nav.leader.handoffs"), path: "/leader/handoffs", undo: true },
        source: t(locale, "agent.sourceRules"),
      };
    } catch (error) {
      return { text: `Could not transfer units: ${errorCode(error)}`, source: t(locale, "agent.sourceRules") };
    }
  }

  // Only ever run the immediate next legitimate step. Anything else is explained,
  // never forced, so a gate cannot be skipped by phrasing.
  const requested = explicitStep || (message && !isQuestion(message) ? parseAction(message) : null);
  let targetFacts = facts;
  let targetCode = code;
  if (!targetFacts && requested && RUNNABLE.has(requested) && user.shgId) {
    const latestActive = await db.order.findFirst({
      where: { shgId: user.shgId, status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      orderBy: { createdAt: "desc" },
      select: { code: true },
    });
    if (latestActive) {
      targetCode = latestActive.code;
      targetFacts = await readOrderFacts(latestActive.code, user.shgId);
    }
  }
  const next = targetFacts ? planForOrder(targetFacts)[0] : null;

  // Moving between tabs: only an explicit navigation verb gets here, and the
  // reply carries the destination so the user sees exactly where Sakhi went.
  const nav = message ? parseNavigationWithRoleCheck(message, "LEADER") : null;
  if (nav?.status === "ok" && (!targetFacts || !requested || !next || next.id !== requested)) {
    const tabName = t(locale, nav.target.labelKey);
    const label = t(locale, "agent.moved", { tab: tabName });
    return {
      text: label,
      skipLocalize: true,
      action: {
        kind: "navigate",
        label,
        path: nav.target.path,
        undo: true,
        highlight: { selector: nav.target.highlightSelector, label: tabName },
      },
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }
  if (nav?.status === "forbidden") {
    return {
      text: t(locale, "agent.notAllowed", { tab: t(locale, nav.labelKey) }),
      skipLocalize: true,
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }
  if (nav?.status === "unclear" && !requested) {
    return {
      text: t(locale, "agent.clarifyNav"),
      skipLocalize: true,
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }

  if (targetFacts && requested && RUNNABLE.has(requested)) {
    if (!next || next.id !== requested) {
      return { code: targetCode, text: t(locale, "agent.notNext"), steps: stepsFor(targetFacts), strategy: strategyView, source: t(locale, "agent.sourceRules") };
    }

    if (requested === "PAYOUT" && !pin) {
      return {
        code: targetCode,
        text: t(locale, "agent.pinNote"),
        needsPin: requested,
        steps: stepsFor(targetFacts),
        strategy: strategyView,
        source: t(locale, "agent.sourceRules"),
      };
    }

    try {
      switch (requested) {
        case "SEND_SAMPLE":
          await sendSampleBatch(targetFacts.order.id, user);
          break;
        case "OPEN_VOTE":
          await openVote(targetFacts.order.id, user);
          break;
        case "CLOSE_VOTE":
          await closeVote(targetFacts.order.id, user);
          break;
        case "ALLOCATE": {
          const members = await db.member.findMany({
            where: { shgId: user.shgId ?? "", active: true },
            orderBy: { memberNo: "asc" },
          });
          const rows = suggestAllocation(members, targetFacts.order.units);
          if (rows.length === 0) throw new Error("BLOCKED:no active members");
          await allocateWork(targetFacts.order.id, rows, user);
          break;
        }
        case "PAYOUT": {
          const result = await runPayout(targetFacts.order.id, pin, user);
          if (result.status === "BLOCKED") throw new Error(`BLOCKED:${result.blockers.join(", ")}`);
          break;
        }
      }
      await audit(user, "SAKHI_STEP_RUN", "order", targetFacts.order.id, { step: requested });
      const after = await readOrderFacts(targetFacts.order.code, user.shgId ?? "");
      const done: Record<string, string> = {
        SEND_SAMPLE: "flash.sakhi_send_sample",
        OPEN_VOTE: "flash.sakhi_open_vote",
        CLOSE_VOTE: "flash.sakhi_close_vote",
        ALLOCATE: "flash.sakhi_allocate",
        PAYOUT: "flash.sakhi_payout",
      };
      return {
        code: targetCode,
        text: t(locale, done[requested] ?? "agent.failed"),
        steps: after ? stepsFor(after) : [],
        strategy: strategyView,
        source: t(locale, "agent.sourceRules"),
        action: {
          kind: "done",
          label: t(locale, done[requested] ?? "agent.failed"),
          path: `/leader/orders/${targetFacts.order.id}`,
        },
      };
    } catch (error) {
      return { code: targetCode, text: t(locale, "agent.failed"), error: errorCode(error), steps: stepsFor(targetFacts), strategy: strategyView };
    }
  }

  /* ------------------------------- answer it ------------------------------ */

  // The model gets the group, the order in focus and the computed moves. It may
  // explain and advise, but every number it is allowed to say is already there.
  const planSteps = facts ? planForOrder(facts) : [];
  const nextStepLine = facts && planSteps[0]
    ? `THE NEXT LEGAL STEP FOR ${facts.order.code} (the record's own verdict: do not suggest another step and do not contradict it): ${t(
        locale,
        planSteps[0].titleKey,
        planSteps[0].whyParams,
      )} — ${softenStatusCodes(t(locale, planSteps[0].whyKey, planSteps[0].whyParams), locale)}`
    : "";

  const factsText = [
    group ? groupFactsToText(group) : "",
    facts ? `ORDER IN FOCUS:\n${factsToText(facts)}` : "",
    nextStepLine,
    tactics.length > 0
      ? `MOVES COMPUTED FROM THESE RECORDS (explain, reorder or improve them, but keep their numbers):\n${tacticsToText(tactics, (key, vars) => t(locale, key, vars))}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  // The rule-based answer, used whenever the model is unavailable or untrustworthy.
  const planText = facts
    ? planForOrder(facts)
        .map((step, index) => `${index + 1}. ${t(locale, step.titleKey)} — ${t(locale, step.whyKey, step.whyParams)}`)
        .join("\n")
    : "";
  const fallback = [
    group
      ? t(locale, "agent.groupSummary", {
          open: group.counts.open,
          received: rupeeShort(group.money.receivedPaise),
          pending: rupeeShort(group.money.payoutPendingPaise),
          blocked: rupeeShort(group.money.blockedPaise),
        })
      : "",
    tactics.length > 0 ? `${t(locale, "agent.tactic.title")}\n${tacticsToText(tactics, (key, vars) => t(locale, key, vars))}` : "",
    planText ? `${t(locale, "agent.planTitle")}\n${planText}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const steps = facts ? stepsFor(facts) : undefined;
  const question = message || t(locale, "agent.defaultQuestion");

  const model = companionModel();
  if (model.available) {
    const result = await model.ask({ question, locale, facts: factsText, history });
    const answer = result.answer.trim().slice(0, 1500);
    if (answer && !hasUnsupportedAmount(answer, factsText)) {
      return {
        code: code || undefined,
        text: softenStatusCodes(answer, locale),
        steps,
        strategy: strategyView.length > 0 ? strategyView : undefined,
        source: `${model.provider} · ${model.model}`,
      };
    }
    return {
      code: code || undefined,
      text: `${fallback}\n\n${t(locale, answer ? "agent.unsure" : "agent.modelBusy")}`,
      steps,
      strategy: strategyView.length > 0 ? strategyView : undefined,
      source: t(locale, "agent.sourceRules"),
    };
  }

  return {
    code: code || undefined,
    text: `${fallback}\n\n${t(locale, "agent.noKey")}`,
    steps,
    strategy: strategyView.length > 0 ? strategyView : undefined,
    source: t(locale, "agent.sourceRules"),
  };
}

/**
 * Member and buyer Sakhi. Read-only, portal-scoped navigation, and facts built
 * from the signed-in person's own rows only. No steps, no PIN, no action.
 */
async function limitedAnswer(
  user: AuthUser,
  locale: Awaited<ReturnType<typeof getLocale>>,
  message: string,
  history: ChatTurn[],
): Promise<SakhiReply> {
  const role = user.role as AgentRole;
  const rules = t(locale, "agent.sourceRules");

  // Buyer: open Message Portal / Message Leader on latest order
  if (role === "BUYER" && message && user.buyerId) {
    const buyerMsgIntent = isOrderMessagePortalQuery(message);
    if (buyerMsgIntent) {
      const latest = await db.order.findFirst({
        where: { buyerId: user.buyerId },
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true, title: true },
      });
      if (latest) {
        return {
          text: `Opening Messages with SHG Leader on order ${latest.code} (${latest.title}).`,
          action: {
            kind: "navigate",
            label: `Order ${latest.code} Messages`,
            path: `/buyer/orders/${latest.id}`,
            undo: true,
            highlight: { selector: '[data-sakhi-id="order-messages-panel"]', label: "Message the SHG Leader here" },
          },
          source: rules,
        };
      }
      return {
        text: "You do not have any orders yet. Opening your orders page.",
        action: { kind: "navigate", label: t(locale, "nav.buyer.orders"), path: "/buyer/orders", undo: true },
        source: rules,
      };
    }
  }

  // Hands-free Member / Buyer verbal commands before navigation
  if (message && isCheckNewOrderQuery(message)) {
    if (role === "BUYER") {
      const latest = await db.order.findFirst({
        where: { buyerId: user.buyerId ?? "", status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
        orderBy: { createdAt: "desc" },
        select: { id: true, code: true, title: true, status: true },
      });
      return {
        text: latest
          ? `Your latest open order is ${latest.code} (${latest.title}). Opening orders.`
          : "You have no open orders right now. Opening orders.",
        action: {
          kind: "navigate",
          label: t(locale, "nav.buyer.orders"),
          path: latest ? `/buyer/orders?highlight=${latest.id}` : "/buyer/orders",
          undo: true,
        },
        source: rules,
      };
    }
    const latest = await db.order.findFirst({
      where: { shgId: user.shgId ?? "", status: { notIn: ["CLOSED", "VOTE_REJECTED"] } },
      orderBy: { createdAt: "desc" },
      select: { id: true, code: true, title: true, units: true, unitLabel: true },
    });
    return {
      text: latest
        ? `Yes! Order ${latest.code} (${latest.title}, ${latest.units} ${latest.unitLabel}) is active. Opening your tasks.`
        : "No active orders right now. Opening your tasks.",
      action: {
        kind: "navigate",
        label: t(locale, "nav.member.tasks"),
        path: latest ? `/member/tasks?highlight=${latest.id}` : "/member/tasks",
        undo: true,
      },
      source: rules,
    };
  }

  if (role === "MEMBER" && message && user.shgId && user.memberId) {
    if (isEarningsQuery(message)) {
      const facts = await readMemberFacts(user.id);
      if (!facts) return { text: t(locale, "errors.NOT_FOUND"), source: rules };
      return {
        text: `You have received ${rupeeShort(facts.paidPaise)} so far, with ${rupeeShort(facts.pendingPaise)} pending. Opening your pay slips.`,
        action: {
          kind: "navigate",
          label: t(locale, "nav.member.pay"),
          path: "/member/pay",
          undo: true,
          highlight: { selector: '[data-sakhi-id="member-pay-panel"]', label: "Your pay slips & earnings" },
        },
        source: rules,
      };
    }

    if (isPendingWorkQuery(message)) {
      const facts = await readMemberFacts(user.id);
      if (!facts) return { text: t(locale, "errors.NOT_FOUND"), source: rules };
      const pendingAllocs = facts.allocations.filter((a) => a.remaining > 0);
      if (pendingAllocs.length === 0) {
        return {
          text: "You have no pending work units right now — all assigned tasks are complete!",
          action: { kind: "navigate", label: t(locale, "nav.member.today"), path: "/member", undo: true },
          source: rules,
        };
      }
      const totalLeft = pendingAllocs.reduce((sum, a) => sum + a.remaining, 0);
      const summary = pendingAllocs
        .slice(0, 3)
        .map((a) => `${a.code} (${a.title}): ${a.remaining} of ${a.units} ${a.unitLabel} left`)
        .join("; ");
      return {
        text: `Yes, you have ${totalLeft} pending unit(s): ${summary}. Opening your unit update screen.`,
        action: {
          kind: "navigate",
          label: t(locale, "nav.member.update"),
          path: "/member/update",
          undo: true,
          highlight: { selector: '[data-sakhi-id="member-update-form"]', label: `${totalLeft} unit(s) pending — update here` },
        },
        source: rules,
      };
    }

    const transfer = parseTransferIntent(message);
    if (transfer) {
      const targetMember = await db.member.findFirst({
        where: { shgId: user.shgId, active: true, name: { contains: transfer.targetName, mode: "insensitive" } },
      });
      if (!targetMember) {
        return { text: `I could not find a member named "${transfer.targetName}" in your group.`, source: rules };
      }
      const alloc = await db.allocation.findFirst({
        where: { memberId: user.memberId, units: { gte: transfer.units }, order: { status: "IN_PRODUCTION" } },
        include: { order: true },
        orderBy: { createdAt: "desc" },
      });
      if (!alloc) {
        return { text: `You do not have ${transfer.units} allocated units in production to transfer.`, source: rules };
      }
      try {
        await requestHandoff(
          {
            orderId: alloc.orderId,
            fromMemberId: user.memberId,
            toMemberId: targetMember.id,
            units: transfer.units,
            reason: "Voice transfer via Sakhi AI",
          },
          user,
        );
        return {
          text: `Done! Requested transfer of ${transfer.units} ${alloc.order.unitLabel} on ${alloc.order.code} to ${targetMember.name}.`,
          action: { kind: "navigate", label: t(locale, "nav.member.handoff"), path: "/member/handoff", undo: true },
          source: rules,
        };
      } catch (error) {
        return { text: `Could not transfer units: ${errorCode(error)}`, source: rules };
      }
    }

    const voteChoice = parseVoteIntent(message);
    if (voteChoice) {
      const openOrder = await db.order.findFirst({
        where: { shgId: user.shgId, status: "VOTING", vote: { status: "OPEN" } },
        orderBy: { createdAt: "desc" },
      });
      if (!openOrder) {
        return { text: "There is no open vote right now.", source: rules };
      }
      try {
        await castBallot(user.memberId, openOrder.id, voteChoice, user);
        return {
          text: `Recorded your ${voteChoice} vote for ${openOrder.code}.`,
          action: { kind: "navigate", label: t(locale, "nav.member.vote"), path: "/member/vote", undo: true },
          source: rules,
        };
      } catch (error) {
        return { text: `Vote could not be saved: ${errorCode(error)}`, source: rules };
      }
    }

    const logUnits = parseLogUnitsIntent(message);
    if (logUnits) {
      const alloc = await db.allocation.findFirst({
        where: { memberId: user.memberId, order: { status: "IN_PRODUCTION" } },
        include: { order: true },
        orderBy: { createdAt: "desc" },
      });
      if (!alloc) {
        return { text: "You have no active production task right now.", source: rules };
      }
      try {
        await recordTaskUpdate(
          { memberId: user.memberId, orderId: alloc.orderId, units: logUnits, clientId: `sakhi-${Date.now()}` },
          user,
        );
        return {
          text: `Saved ${logUnits} ${alloc.order.unitLabel} on ${alloc.order.code}.`,
          action: {
            kind: "done",
            label: t(locale, "nav.member.update"),
            path: "/member/update",
            highlight: { selector: '[data-sakhi-id="member-update-form"]', label: `Updated +${logUnits} ${alloc.order.unitLabel}!` },
          },
          source: rules,
        };
      } catch (error) {
        return { text: `Could not log units: ${errorCode(error)}`, source: rules };
      }
    }
  }

  // Highlight target for Member / Buyer / Ops
  const roleHighlight = message ? parseHighlightTarget(message, user.role) : null;
  if (roleHighlight) {
    return {
      text: `Showing you: ${roleHighlight.label}`,
      action: {
        kind: "navigate",
        label: roleHighlight.label,
        path: roleHighlight.path,
        undo: true,
        highlight: { selector: roleHighlight.selector, label: roleHighlight.label },
      },
      source: rules,
    };
  }

  // "open my pay slip" moves the member's own app, never a leader screen.
  const nav = message ? parseNavigationWithRoleCheck(message, user.role) : null;
  if (nav?.status === "ok") {
    const tabName = t(locale, nav.target.labelKey);
    const label = t(locale, "agent.moved", { tab: tabName });
    return {
      text: label,
      skipLocalize: true,
      action: {
        kind: "navigate",
        label,
        path: nav.target.path,
        undo: true,
        highlight: { selector: nav.target.highlightSelector, label: tabName },
      },
      source: rules,
    };
  }
  if (nav?.status === "forbidden") {
    return {
      text: t(locale, "agent.notAllowed", { tab: t(locale, nav.labelKey) }),
      skipLocalize: true,
      source: rules,
    };
  }
  if (nav?.status === "unclear") {
    return {
      text: t(locale, "agent.clarifyNav"),
      skipLocalize: true,
      source: rules,
    };
  }

  // The step/PIN fields only exist for the leader. A crafted one does nothing.
  if (!message) return { text: t(locale, "agent.readOnly"), source: rules };

  let factsText = "";
  let fallback = "";

  if (role === "MEMBER") {
    const facts = await readMemberFacts(user.id);
    if (!facts) return { text: t(locale, "errors.NOT_FOUND"), source: rules };

    const remaining = facts.allocations.reduce((sum, row) => sum + row.remaining, 0);
    fallback = [
      facts.allocations.length === 0
        ? t(locale, "member.today.noTask")
        : t(locale, "agent.member.summary", {
            units: remaining,
            orders: facts.allocations.length,
            paid: rupeeShort(facts.paidPaise),
            pending: rupeeShort(facts.pendingPaise),
          }),
      ...facts.allocations
        .filter((row) => row.remaining > 0)
        .slice(0, 4)
        .map((row) =>
          t(locale, "agent.member.line", {
            code: row.code,
            title: row.title,
            done: row.confirmed,
            units: row.units,
            left: row.remaining,
          }),
        ),
    ].join("\n");
    factsText = memberFactsToText(facts);
  } else if (user.role === "OPS") {
    const [totalGroups, processingPayouts, openDisputes] = await Promise.all([
      db.shg.count(),
      db.payout.count({ where: { status: "PROCESSING" } }),
      db.dispute.count({ where: { status: "OPEN" } }),
    ]);
    fallback = `Ops status: ${totalGroups} SHG group(s), ${processingPayouts} processing payout(s), and ${openDisputes} open dispute(s).`;
    factsText = fallback;
  } else {
    const facts = await readBuyerFacts(user.buyerId ?? "");
    if (!facts) return { text: t(locale, "errors.NOT_FOUND"), source: rules };

    fallback = [
      facts.orders.length === 0
        ? t(locale, "buyer.orders.none")
        : t(locale, "agent.buyer.summary", {
            open: facts.openCount,
            awaiting: facts.awaitingSample,
            balance: rupeeShort(facts.balanceDuePaise),
          }),
      ...facts.orders.slice(0, 4).map((row) =>
        t(locale, "agent.buyer.line", {
          code: row.code,
          title: row.title,
          status: t(locale, `status.${row.status}`),
          done: row.verifiedUnits,
          units: row.units,
        }),
      ),
    ].join("\n");
    factsText = buyerFactsToText(facts);
  }

  const model = companionModel();
  if (model.available) {
    const result = await model.ask({ question: message, locale, facts: factsText, history, role });
    const answer = result.answer.trim().slice(0, 1200);
    if (answer && !hasUnsupportedAmount(answer, factsText)) {
      return { text: softenStatusCodes(answer, locale), source: `${model.provider} · ${model.model}` };
    }
    return {
      text: `${fallback}\n\n${t(locale, answer ? "agent.unsure" : "agent.modelBusy")}`,
      source: rules,
    };
  }

  return { text: `${fallback}\n\n${t(locale, "agent.noKey")}`, source: rules };
}
