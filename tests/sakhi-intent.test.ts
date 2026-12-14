import { describe, expect, it } from "vitest";
import {
  detectInputLanguage,
  extractOrderCode,
  parseAction,
  parseNavigation,
  parseNavigationWithRoleCheck,
} from "@/lib/agent/intent";

describe("sakhi intent", () => {
  it("finds an order code in plain sentences", () => {
    expect(extractOrderCode("close the vote on ORD-1002")).toBe("ORD-1002");
    expect(extractOrderCode("ord 1003 status?")).toBe("ORD-1003");
    expect(extractOrderCode("what about 1004")).toBe("ORD-1004");
    expect(extractOrderCode("hello there")).toBeNull();
  });

  it("reads the four actions it may run", () => {
    expect(parseAction("open the vote for ORD-1001")).toBe("OPEN_VOTE");
    expect(parseAction("close and tally it")).toBe("CLOSE_VOTE");
    expect(parseAction("split the work evenly")).toBe("ALLOCATE");
    expect(parseAction("release the payment")).toBe("PAYOUT");
    expect(parseAction("why is this late?")).toBeNull();
  });

  it("does not confuse closing with opening", () => {
    expect(parseAction("close the vote")).toBe("CLOSE_VOTE");
    expect(parseAction("start the vote")).toBe("OPEN_VOTE");
  });

  it("understands Hindi and Kannada verbs", () => {
    expect(parseAction("वोट बंद करो")).toBe("CLOSE_VOTE");
    expect(parseAction("काम बाँट दो")).toBe("ALLOCATE");
    expect(parseAction("ಮತ ಮುಚ್ಚಿ")).toBe("CLOSE_VOTE");
    expect(parseAction("ಪಾವತಿ ಮಾಡಿ")).toBe("PAYOUT");
  });

  it("opens dashboards across English, Hindi, Kannada, Hinglish, and Kanglish (5+ phrases per feature)", () => {
    const leaderDashboardPhrases = [
      "open my dashboard",
      "मेरा डैशबोर्ड खोलो",
      "ನನ್ನ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ",
      "dashboard kholo",
      "nanna mukhyaputa torisu",
    ];
    for (const phrase of leaderDashboardPhrases) {
      expect(parseNavigation(phrase, "LEADER")?.actionId).toBe("open_dashboard");
      expect(parseNavigation(phrase, "LEADER")?.path).toBe("/leader");
    }

    const buyerDashboardPhrases = [
      "open dashboard",
      "डैशबोर्ड खोलिए",
      "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೋರಿಸಿ",
      "home jao",
      "mukhyaputa tere",
    ];
    for (const phrase of buyerDashboardPhrases) {
      expect(parseNavigation(phrase, "BUYER")?.actionId).toBe("open_dashboard");
      expect(parseNavigation(phrase, "BUYER")?.path).toBe("/buyer");
    }
  });

  it("opens orders, members, and payouts in English, Hindi, Kannada, Hinglish, and Kanglish", () => {
    const orderPhrases = [
      "open orders",
      "ऑर्डर दिखाओ",
      "ಆರ್ಡರ್ ತೆರೆಯಿರಿ",
      "orders kholo",
      "order torisu",
    ];
    for (const p of orderPhrases) {
      expect(parseNavigation(p, "LEADER")?.actionId).toBe("open_orders");
    }

    const memberPhrases = [
      "show members",
      "सदस्य दिखाओ",
      "ಸದಸ್ಯರು ತೋರಿಸಿ",
      "sadasya dikhao",
      "member list kholo",
    ];
    for (const p of memberPhrases) {
      expect(parseNavigation(p, "LEADER")?.actionId).toBe("open_members");
    }

    const payoutPhrases = [
      "open payouts",
      "भुगतान खोलो",
      "ಪಾವತಿ ತೆರೆಯಿರಿ",
      "paisa dikhao",
      "pavati torisu",
    ];
    for (const p of payoutPhrases) {
      expect(parseNavigation(p, "LEADER")?.actionId).toBe("open_payouts");
    }
  });

  it("enforces role boundaries and flags unclear navigation", () => {
    const memberAskingMembers = parseNavigationWithRoleCheck("open members", "MEMBER");
    expect(memberAskingMembers?.status).toBe("forbidden");

    const unclear = parseNavigationWithRoleCheck("कृपया कुछ खोलो", "LEADER");
    expect(unclear?.status).toBe("unclear");

    expect(detectInputLanguage("मेरा डैशबोर्ड खोलो", "en")).toBe("hi");
    expect(detectInputLanguage("ನನ್ನ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಿರಿ", "en")).toBe("kn");
    expect(detectInputLanguage("dashboard kholo", "en")).toBe("hi");
    expect(detectInputLanguage("dashboard torisu", "en")).toBe("kn");
  });
});
