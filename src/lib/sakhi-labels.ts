import type { SakhiLabels } from "@/components/Sakhi";
import { t, type Locale } from "@/lib/i18n";
import type { Role } from "@/lib/types";

/** Only the portals that show Sakhi. */
export type SakhiRole = Extract<Role, "LEADER" | "MEMBER" | "BUYER" | "OPS">;

export function buildSakhiLabels(locale: Locale, role: SakhiRole): SakhiLabels {
  const common = {
    name: t(locale, "agent.name"),
    send: t(locale, "agent.ask"),
    run: t(locale, "agent.run"),
    pinOpen: t(locale, "agent.pinOpen"),
    pinNote: t(locale, "agent.pinNote"),
    confirm: t(locale, "agent.confirm"),
    thinking: t(locale, "agent.thinking"),
    close: t(locale, "agent.close"),
    cannot: t(locale, "agent.cannot"),
    dragHint: t(locale, "agent.dragHint"),
    listen: t(locale, "agent.listen"),
    stop: t(locale, "agent.stop"),
    readPage: t(locale, "agent.readPage"),
    voiceOn: t(locale, "agent.voiceOn"),
    voiceOff: t(locale, "agent.voiceOff"),
    speaking: t(locale, "agent.speaking"),
    stopped: t(locale, "agent.stopped"),
    readingPage: t(locale, "agent.readingPage"),
    pageEmpty: t(locale, "agent.pageEmpty"),
    voiceHint: t(locale, "agent.voiceHint"),
    micStart: t(locale, "agent.micStart"),
    micStop: t(locale, "agent.micStop"),
    listening: t(locale, "agent.listening"),
    micUnsupported: t(locale, "agent.micUnsupported"),
    micDenied: t(locale, "agent.micDenied"),
    micFailed: t(locale, "agent.micFailed"),
    handsFree: t(locale, "agent.handsFree"),
    strategyTitle: t(locale, "agent.tactic.title"),
    sourceLabel: t(locale, "agent.sourceLabel"),
    undo: t(locale, "agent.undo"),
  };

  if (role === "OPS") {
    return {
      ...common,
      welcome: "Namaste! Ask me to open Onboarding, Payments, Disputes, Voice/IVR, or check Ops status.",
      placeholder: "e.g. Open voice logs, show pending payouts...",
      suggestions: [
        "Show Ops status",
        "Open pending payouts",
        "Open voice logs",
      ],
    };
  }

  if (role === "MEMBER") {
    return {
      ...common,
      welcome: t(locale, "agent.member.welcome"),
      placeholder: t(locale, "agent.member.placeholder"),
      suggestions: [
        t(locale, "agent.member.suggest.work"),
        t(locale, "agent.member.suggest.units"),
        t(locale, "agent.member.suggest.pay"),
      ],
    };
  }

  if (role === "BUYER") {
    return {
      ...common,
      welcome: t(locale, "agent.buyer.welcome"),
      placeholder: t(locale, "agent.buyer.placeholder"),
      suggestions: [
        t(locale, "agent.buyer.suggest.sample"),
        t(locale, "agent.buyer.suggest.delivery"),
        t(locale, "agent.buyer.suggest.bill"),
      ],
    };
  }

  return {
    ...common,
    welcome: t(locale, "agent.welcome"),
    placeholder: t(locale, "agent.askPlaceholder"),
    suggestions: [
      t(locale, "agent.suggest.week"),
      t(locale, "agent.suggest.money"),
      t(locale, "agent.suggest.more"),
      t(locale, "agent.suggest.order"),
    ],
  };
}
