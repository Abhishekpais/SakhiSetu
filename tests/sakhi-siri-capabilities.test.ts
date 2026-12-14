import { describe, expect, it } from "vitest";
import {
  detectInputLanguage,
  isCheckNewOrderQuery,
  isClearHighlightIntent,
  isEarningsQuery,
  isOrderMessagePortalQuery,
  isPendingWorkQuery,
  isWhoNotVotedQuery,
  parseHighlightTarget,
  parseIvrCallIntent,
  parseLogUnitsIntent,
  parseNavigationWithRoleCheck,
  parseSendMessageIntent,
  parseTransferIntent,
} from "@/lib/agent/intent";

describe("Sakhi AI Siri-style intents across all 4 portals", () => {
  it("detects pending work queries in English, Hindi, and Kannada", () => {
    expect(isPendingWorkQuery("Show if my work is pending")).toBe(true);
    expect(isPendingWorkQuery("How many units are remaining?")).toBe(true);
    expect(isPendingWorkQuery("मेरा काम बाकी है क्या?")).toBe(true);
    expect(isPendingWorkQuery("ನನ್ನ ಕೆಲಸ ಬಾಕಿ ಇದೆಯೇ?")).toBe(true);
    expect(isPendingWorkQuery("Open dashboard")).toBe(false);
  });

  it("parses unit updates including 'update my work units by X'", () => {
    expect(parseLogUnitsIntent("update my work units by 5")).toBe(5);
    expect(parseLogUnitsIntent("add 3 units")).toBe(3);
    expect(parseLogUnitsIntent("completed 10 pieces")).toBe(10);
    expect(parseLogUnitsIntent("4 units done")).toBe(4);
  });

  it("parses send message intents for non-voters, all members, and named members", () => {
    expect(parseSendMessageIntent("Send a message to everyone who hasn't voted")).toEqual({
      target: "NON_VOTERS",
      body: undefined,
    });
    expect(parseSendMessageIntent("Send SMS to Vikas: meeting at 5 PM")).toEqual({
      target: "NAMED",
      recipientName: "Vikas",
      body: "meeting at 5 PM",
    });
    expect(parseSendMessageIntent("Remind all members: complete units by Friday")).toEqual({
      target: "ALL_MEMBERS",
      body: "complete units by Friday",
    });
  });

  it("resolves highlight targets for Member, Leader, Buyer, and Ops", () => {
    expect(parseHighlightTarget("show me the vote button", "MEMBER")?.selector).toBe('[data-sakhi-id="vote-yes-btn"]');
    expect(parseHighlightTarget("highlight where to update work units", "MEMBER")?.path).toBe("/member/update");
    expect(parseHighlightTarget("highlight send sms button", "LEADER")?.selector).toBe('[data-sakhi-id="sms-send-btn"]');
    expect(parseHighlightTarget("where is the pay button", "BUYER")?.path).toBe("/buyer/orders");
    expect(parseHighlightTarget("highlight voice logs", "OPS")?.path).toBe("/ops/voice");
  });

  it("supports OPS navigation and clear highlight intents", () => {
    const opsNav = parseNavigationWithRoleCheck("open pending payouts", "OPS");
    expect(opsNav?.status).toBe("ok");
    if (opsNav?.status === "ok") {
      expect(opsNav.target.path).toBe("/ops/payments");
    }
    expect(isWhoNotVotedQuery("Who hasn't voted yet?")).toBe(true);
    expect(isClearHighlightIntent("clear highlight")).toBe(true);
  });
});

describe("Code-mixed Kanglish/Kannada in English UI, IVR, and earnings", () => {
  it("understands send sms and Kanglish sms commands", () => {
    expect(parseSendMessageIntent("send sms")).toEqual({ target: "ALL_MEMBERS", body: undefined });
    expect(parseSendMessageIntent("Prajwal ge sms kalsu")).toEqual({
      target: "NAMED",
      recipientName: "Prajwal",
      body: undefined,
    });
    expect(parseSendMessageIntent("ellaru ge sms kalisu: meeting at 4pm")).toEqual({
      target: "ALL_MEMBERS",
      body: "meeting at 4pm",
    });
  });

  it("understands IVR call intents in English and Kanglish", () => {
    expect(parseIvrCallIntent("start ivr call")).toEqual({ target: "NON_VOTERS" });
    expect(parseIvrCallIntent("call Prajwal")).toEqual({ target: "NAMED", recipientName: "Prajwal" });
    expect(parseIvrCallIntent("Prajwal ge call maadu")).toEqual({ target: "NAMED", recipientName: "Prajwal" });
  });

  it("understands Kanglish orders, pending work, unit transfers, and earnings", () => {
    expect(isCheckNewOrderQuery("hosa order bandideya?")).toBe(true);
    expect(isPendingWorkQuery("nanna kelasa pending ideya?")).toBe(true);
    expect(isWhoNotVotedQuery("yaru vote madilla")).toBe(true);
    expect(isEarningsQuery("nanna hana eshtu")).toBe(true);
    expect(isEarningsQuery("how much money did I earn?")).toBe(true);
    expect(parseTransferIntent("Prajwal ge 5 unit kodi")).toEqual({ units: 5, targetName: "Prajwal" });
    expect(parseLogUnitsIntent("3 unit mugiside")).toBe(3);
  });

  it("highlights leader and member targets with Kanglish phrases", () => {
    expect(parseHighlightTarget("payout torsu", "LEADER")?.selector).toBe('[data-sakhi-id="leader-payouts-panel"]');
    expect(parseHighlightTarget("order ellide", "LEADER")?.path).toBe("/leader/orders");
    expect(parseHighlightTarget("pay slip torsu", "MEMBER")?.selector).toBe('[data-sakhi-id="member-pay-panel"]');
  });

  it("handles mixed Kanglish in English UI without breaking language detection", () => {
    expect(detectInputLanguage("send sms to Prajwal", "en")).toBe("en");
    expect(detectInputLanguage("send sms to Prajwal kalsu", "en")).toBe("kn");
    expect(detectInputLanguage("ಪುಟ ತೋರಿಸು", "en")).toBe("kn");
  });

  it("routes message portal and order message requests without false SMS recipient matches", () => {
    expect(parseSendMessageIntent("open the message portal")).toBeNull();
    expect(parseSendMessageIntent("message portal")).toBeNull();
    expect(isOrderMessagePortalQuery("open the message portal")).toBe("MESSAGE_PORTAL");
    expect(isOrderMessagePortalQuery("open order messages")).toBe("ORDER_CHAT");
    expect(isOrderMessagePortalQuery("message the buyer")).toBe("ORDER_CHAT");
    expect(isOrderMessagePortalQuery("message leader")).toBe("ORDER_CHAT");

    const leaderMsgNav = parseNavigationWithRoleCheck("open the message portal", "LEADER");
    expect(leaderMsgNav?.status).toBe("ok");
    if (leaderMsgNav?.status === "ok") {
      expect(leaderMsgNav.target.path).toBe("/leader/messages");
    }

    const leaderUpdateNav = parseNavigationWithRoleCheck("open update units", "LEADER");
    expect(leaderUpdateNav?.status).toBe("ok");
    if (leaderUpdateNav?.status === "ok") {
      expect(leaderUpdateNav.target.path).toBe("/leader/update");
    }
  });
});
