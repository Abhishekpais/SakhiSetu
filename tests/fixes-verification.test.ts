import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "@/middleware";
import { computeSmsSegments } from "@/lib/sms-segments";
import {
  buildOrderedIvrScript,
  buildPromptGatherXml,
  buildVoteResultXml,
} from "@/lib/ivr/xml";

const { getSessionMock, redirectMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  redirectMock: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: redirectMock }));
vi.mock("@/lib/session", () => ({
  getSessionUser: getSessionMock,
  createSession: vi.fn(),
  destroySession: vi.fn(),
}));

import { requireRole } from "@/lib/auth";

describe("Voice-to-SMS segments", () => {
  it("calculates GSM-7 segments for English and UCS-2 Unicode segments for Hindi/Kannada", () => {
    const en = computeSmsSegments("Meeting tomorrow at 5 PM.");
    expect(en.encoding).toBe("GSM-7");
    expect(en.isUnicode).toBe(false);
    expect(en.segments).toBe(1);

    const hi = computeSmsSegments("कल शाम 5 बजे बैठक है। कृपया समय पर आएं।");
    expect(hi.encoding).toBe("UCS-2");
    expect(hi.isUnicode).toBe(true);
    expect(hi.perSegmentLimit).toBe(70);
    expect(hi.segments).toBe(1);

    const longKn = computeSmsSegments("ಕನ್ನಡ ".repeat(20));
    expect(longKn.encoding).toBe("UCS-2");
    expect(longKn.segments).toBeGreaterThan(1);
  });
});

describe("Sign Out and Protected Route Guard", () => {
  it("sets no-store cache headers on protected routes", () => {
    const req = new NextRequest("http://localhost:3000/leader/payouts");
    const res = middleware(req);
    expect(res.headers.get("Cache-Control")).toContain("no-store");
    expect(res.headers.get("Pragma")).toBe("no-cache");
  });

  it("blocks protected routes and redirects to /login after session is cleared", async () => {
    getSessionMock.mockResolvedValueOnce(null);
    await expect(requireRole("LEADER")).rejects.toThrow("NEXT_REDIRECT:/login");

    getSessionMock.mockResolvedValueOnce(null);
    await expect(requireRole("BUYER")).rejects.toThrow("NEXT_REDIRECT:/login");

    getSessionMock.mockResolvedValueOnce(null);
    await expect(requireRole("MEMBER")).rejects.toThrow("NEXT_REDIRECT:/login");
  });
});

describe("IVR XML flow & DTMF", () => {
  it("orders Greeting -> Message -> Options in en, hi, kn", () => {
    expect(buildOrderedIvrScript("Confirm order 1002.", "en")).toContain("Namaste from SakhiSetu.");
    expect(buildOrderedIvrScript("Confirm order 1002.", "en")).toContain("Please say your option: Yes or No.");
    expect(buildOrderedIvrScript("ऑर्डर पक्का करें।", "hi")).toContain("सखीसेतु की ओर से नमस्ते");
    expect(buildOrderedIvrScript("ಆರ್ಡರ್ ದೃಢೀಕರಿಸಿ.", "kn")).toContain("ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಹೇಳಿ");
  });

  it("generates escaped Gather speech+DTMF XML and caps retries at 2", () => {
    const xml = buildPromptGatherXml({
      actionUrl: "https://example.com/api/ivr/vote?format=xml&a=1&b=2",
      message: "Check <batch> & confirm",
      locale: "en",
    });
    expect(xml).toContain('<Gather input="speech dtmf" language="en-IN" numDigits="1" timeout="10" method="POST"');
    expect(xml).toContain("Check &lt;batch&gt; &amp; confirm");

    const okXml = buildVoteResultXml({
      digit: "1",
      locale: "hi",
      retryCount: 0,
      actionUrl: "https://example.com/api/ivr/vote",
      message: "Test",
    });
    expect(okXml).toContain("<Hangup/>");
    expect(okXml).toContain("धन्यवाद");

    const goodbyeXml = buildVoteResultXml({
      digit: null,
      locale: "kn",
      retryCount: 2,
      actionUrl: "https://example.com/api/ivr/vote",
      message: "Test",
    });
    expect(goodbyeXml).not.toContain("<Gather");
    expect(goodbyeXml).toContain("<Hangup/>");
  });
});
