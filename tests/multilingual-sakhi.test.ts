import { describe, expect, it } from "vitest";
import { LOCALES, MAIN_LOCALES, OTHER_LOCALES, t } from "@/lib/i18n";
import {
  detectInputLanguage,
  isCheckNewOrderQuery,
  isClearHighlightIntent,
  isPendingWorkQuery,
  isWhoNotVotedQuery,
  parseHighlightTarget,
  parseLogUnitsIntent,
  parseNavigationWithRoleCheck,
  parseSendMessageIntent,
  parseVoteIntent,
} from "@/lib/agent/intent";

describe("12-language support & Sakhi AI multilingual capabilities", () => {
  it("exposes 3 main locales and 9 other Indian locales", () => {
    expect(MAIN_LOCALES).toEqual(["en", "hi", "kn"]);
    expect(OTHER_LOCALES).toEqual(["ta", "te", "mr", "bn", "gu", "ml", "pa", "or", "as"]);
    expect(LOCALES).toHaveLength(12);
    for (const loc of LOCALES) {
      expect(t(loc, "common.appName").length).toBeGreaterThan(0);
      expect(t(loc, "agent.name").length).toBeGreaterThan(0);
    }
  });

  it("detects all 12 scripts accurately", () => {
    expect(detectInputLanguage("Open orders")).toBe("en");
    expect(detectInputLanguage("ऑर्डर खोलो")).toBe("hi");
    expect(detectInputLanguage("ಆರ್ಡರ್ ತೆರೆ")).toBe("kn");
    expect(detectInputLanguage("ஆர்டர் திற")).toBe("ta");
    expect(detectInputLanguage("ఆర్డర్ తెరువు")).toBe("te");
    expect(detectInputLanguage("माझे काम दाखवा")).toBe("mr");
    expect(detectInputLanguage("অর্ডার খোলো")).toBe("bn");
    expect(detectInputLanguage("ઓર્ડર ખોલો")).toBe("gu");
    expect(detectInputLanguage("ഓർഡർ തുറക്കൂ")).toBe("ml");
    expect(detectInputLanguage("ਆਰਡਰ ਖੋਲ੍ਹੋ")).toBe("pa");
    expect(detectInputLanguage("ଅର୍ଡର ଖୋଲ")).toBe("or");
    expect(detectInputLanguage("অৰ্ডাৰ খোলক", "as")).toBe("as");
  });

  it("resolves Sakhi navigation, pending work, and highlight intents across regional languages", () => {
    // Tamil navigation & highlight
    expect(parseNavigationWithRoleCheck("ஆர்டர் திற", "LEADER")?.status).toBe("ok");
    expect(parseHighlightTarget("வாக்கு எங்கே", "MEMBER")?.selector).toBe('[data-sakhi-id="vote-yes-btn"]');

    // Telugu & Marathi pending work
    expect(isPendingWorkQuery("బకాయి పని చూపించు")).toBe(true);
    expect(isPendingWorkQuery("माझे काम बाकी आहे का")).toBe(true);

    // Bengali, Gujarati, Malayalam, Punjabi, Odia navigation
    expect(parseNavigationWithRoleCheck("অর্ডার খোলো", "LEADER")?.status).toBe("ok");
    expect(parseNavigationWithRoleCheck("ઓર્ડર ખોલો", "LEADER")?.status).toBe("ok");
    expect(parseNavigationWithRoleCheck("ഓർഡർ തുറക്കൂ", "LEADER")?.status).toBe("ok");
    expect(parseNavigationWithRoleCheck("ਆਰਡਰ ਖੋਲ੍ਹੋ", "LEADER")?.status).toBe("ok");
    expect(parseNavigationWithRoleCheck("ଅର୍ଡର ଖୋଲ", "LEADER")?.status).toBe("ok");
  });

  it("supports non-voters, send message, unit updates, vote, new order, and clear highlight across regional languages", () => {
    expect(isWhoNotVotedQuery("யார் வாக்களிக்கவில்லை")).toBe(true);
    expect(isWhoNotVotedQuery("ఎవరు ఓటు వేయలేదు")).toBe(true);
    expect(isWhoNotVotedQuery("कोणी मतदान केले नाही")).toBe(true);

    expect(parseSendMessageIntent("சந்தேஷ்: செய்தி அனுப்பு")).not.toBeNull();
    expect(parseSendMessageIntent("సందేశం పంపు")).not.toBeNull();
    expect(parseSendMessageIntent("संदेश पाठवा")).not.toBeNull();

    expect(parseLogUnitsIntent("5 யூனிட் முடித்தேன்")).toBe(5);
    expect(parseLogUnitsIntent("3 యూనిట్ పూర్తి")).toBe(3);

    expect(parseVoteIntent("ஆம் வாக்களி")).toBe("YES");
    expect(parseVoteIntent("అవును ఓటు")).toBe("YES");
    expect(parseVoteIntent("नाही मतदान")).toBe("NO");

    expect(isCheckNewOrderQuery("புதிய ஆர்டர்")).toBe(true);
    expect(isClearHighlightIntent("நீக்கு")).toBe(true);

    // Direct tab names without explicit verb + highlightSelector across languages
    expect(parseNavigationWithRoleCheck("ಆರ್ಡರ್", "LEADER")).toMatchObject({
      status: "ok",
      target: { path: "/leader/orders" },
    });
    expect(parseNavigationWithRoleCheck("भुगतान", "LEADER")).toMatchObject({
      status: "ok",
      target: { path: "/leader/payouts" },
    });
    expect(parseNavigationWithRoleCheck("ಮಾರುಕಟ್ಟೆ", "BUYER")).toMatchObject({
      status: "ok",
      target: { path: "/buyer/marketplace" },
    });
    expect(parseNavigationWithRoleCheck("उत्पाद", "LEADER")).toMatchObject({
      status: "ok",
      target: { path: "/leader/products" },
    });
  });
});
