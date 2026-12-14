import { beforeEach, describe, expect, it, vi } from "vitest";

const { getSessionMock, askMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  askMock: vi.fn(),
}));

vi.mock("@/lib/session", () => ({
  getSessionUser: getSessionMock,
}));

vi.mock("@/integrations/companion", () => ({
  companionModel: () => ({
    name: "mock-companion",
    available: true,
    ask: askMock,
  }),
}));

import { POST } from "@/app/api/leader/draft-message/route";
import { fixBasicGrammar } from "@/lib/grammar";
import { phoneTail10 } from "@/lib/phone";

function makeReq(body: unknown) {
  return new Request("http://127.0.0.1:3000/api/leader/draft-message", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("phoneTail10 utility", () => {
  it("normalizes +91, 0-prefixed, and spaced numbers to last 10 digits", () => {
    expect(phoneTail10("+91 63647-59251")).toBe("6364759251");
    expect(phoneTail10("06364759251")).toBe("6364759251");
    expect(phoneTail10("6364759251")).toBe("6364759251");
  });
});

describe("fixBasicGrammar deterministic fallback", () => {
  it("fixes spacing, punctuation, and capitalization for Latin and Devanagari text", () => {
    expect(fixBasicGrammar("  hello   all members ,meeting at 5pm  ")).toBe(
      "Hello all members, meeting at 5pm.",
    );
    expect(fixBasicGrammar("कल बैठक 5 बजे है  ")).toBe("कल बैठक 5 बजे है।");
    expect(fixBasicGrammar("")).toBe("");
  });
});

describe("POST /api/leader/draft-message auth & multilingual grammar correction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects unauthenticated requests with 401 and non-leader/ops roles with 403", async () => {
    getSessionMock.mockResolvedValueOnce(null);
    const res401 = await POST(makeReq({ spokenText: "meeting tomorrow" }));
    expect(res401.status).toBe(401);

    getSessionMock.mockResolvedValueOnce({ id: "u1", role: "MEMBER", shgId: "s1" });
    const res403 = await POST(makeReq({ spokenText: "meeting tomorrow" }));
    expect(res403.status).toBe(403);
  });

  it("corrects grammar in any language when mode is proofread", async () => {
    getSessionMock.mockResolvedValue({ id: "u1", role: "LEADER", shgId: "s1" });
    askMock.mockResolvedValueOnce({
      answer: "Tomorrow we will have a meeting at 5 PM.",
    });

    const res = await POST(
      makeReq({
        spokenText: "tomorrow we has meeting at 5 pm",
        locale: "auto",
        mode: "proofread",
      }),
    );
    const json = (await res.json()) as { ok: boolean; message: string; corrected: boolean };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.corrected).toBe(true);
    expect(json.message).toBe("Tomorrow we will have a meeting at 5 PM.");
    expect(askMock).toHaveBeenCalledTimes(1);
  });

  it("strips any AI preamble like 'The language is... The corrected sentence is...'", async () => {
    getSessionMock.mockResolvedValue({ id: "u1", role: "LEADER", shgId: "s1" });
    askMock.mockResolvedValueOnce({
      answer: "The language is English. The corrected sentence is tomorrow we have a meeting at 5 pm please come.",
    });

    const res = await POST(
      makeReq({
        spokenText: "tomorrow we has meeting at 5 pm please comes",
        locale: "auto",
        mode: "proofread",
      }),
    );
    const json = (await res.json()) as { ok: boolean; message: string };
    expect(res.status).toBe(200);
    expect(json.message).toBe("Tomorrow we have a meeting at 5 pm please come.");
  });

  it("falls back cleanly to fixBasicGrammar if AI fails", async () => {
    getSessionMock.mockResolvedValue({ id: "u1", role: "LEADER", shgId: "s1" });
    askMock.mockRejectedValueOnce(new Error("API timeout"));

    const res = await POST(
      makeReq({
        spokenText: "  please come   on time ,thank you  ",
        locale: "auto",
        mode: "proofread",
      }),
    );
    const json = (await res.json()) as { ok: boolean; message: string };
    expect(res.status).toBe(200);
    expect(json.ok).toBe(true);
    expect(json.message).toBe("Please come on time, thank you.");
  });
});
