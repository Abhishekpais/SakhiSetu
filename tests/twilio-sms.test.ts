import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hasTwilioSms, twilioSms } from "@/integrations/twilio";
import { resetMockSms } from "@/integrations/twilio/mock";
import { twilioSignature, verifyTwilioSignature } from "@/integrations/twilio/signature";
import { toE164 } from "@/lib/phone";

const creds = {
  TWILIO_ACCOUNT_SID: "AC_TEST_ACCOUNT_SID",
  TWILIO_AUTH_TOKEN: "test-token",
  TWILIO_FROM_NUMBER: "+12025550123",
  APP_ORIGIN: "https://example.test",
};

function setCreds(overrides: Record<string, string> = {}) {
  const merged = { ...creds, ...overrides };
  for (const [key, value] of Object.entries(merged)) {
    if (value === "") delete process.env[key];
    else process.env[key] = value;
  }
}

function clearCreds() {
  for (const key of [...Object.keys(creds), "TWILIO_MESSAGING_SERVICE_SID"]) {
    delete process.env[key];
  }
}

describe("phone numbers", () => {
  it("normalises Indian numbers to E.164", () => {
    expect(toE164("9876543210")).toBe("+919876543210");
    expect(toE164("098765 43210")).toBe("+919876543210");
    expect(toE164("919876543210")).toBe("+919876543210");
  });

  it("rejects a number that is not a mobile", () => {
    expect(() => toE164("12345")).toThrow(/valid Indian/);
  });
});

describe("twilio sms adapter", () => {
  beforeEach(() => {
    clearCreds();
    setCreds();
    resetMockSms();
  });

  afterEach(() => {
    clearCreds();
    vi.unstubAllGlobals();
    resetMockSms();
  });

  it("needs the auth token and a sender", () => {
    expect(hasTwilioSms()).toBe(true);
    delete process.env.TWILIO_FROM_NUMBER;
    expect(hasTwilioSms()).toBe(false);
    setCreds();
    delete process.env.TWILIO_AUTH_TOKEN;
    expect(hasTwilioSms()).toBe(false);
  });

  it("posts a message with the sender and status callback", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ sid: "SM123", status: "queued" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await twilioSms().sendSms({ to: "9876543210", body: "Work starts at 9 am." });

    expect(result).toEqual({ messageId: "SM123" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/2010-04-01/Accounts/AC_TEST_ACCOUNT_SID/Messages.json");
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${Buffer.from("AC_TEST_ACCOUNT_SID:test-token").toString("base64")}`,
    );
    const body = new URLSearchParams(String(init.body));
    expect(body.get("To")).toBe("+919876543210");
    expect(body.get("From")).toBe("+12025550123");
    expect(body.get("Body")).toBe("Work starts at 9 am.");
    expect(body.get("StatusCallback")).toBe("https://example.test/api/webhooks/twilio/sms");
  });

  it("uses a Messaging Service sender when configured", async () => {
    setCreds({ TWILIO_FROM_NUMBER: "", TWILIO_MESSAGING_SERVICE_SID: "MG123" });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ sid: "SM9", status: "queued" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);

    await twilioSms().sendSms({ to: "+919876543210", body: "Hello" });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("MessagingServiceSid")).toBe("MG123");
    expect(body.get("From")).toBeNull();
  });

  it("surfaces the provider error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ message: "unverified recipient" }), { status: 400 })),
    );

    await expect(twilioSms().sendSms({ to: "9876543210", body: "Hi" })).rejects.toThrow(
      /400.*unverified recipient/,
    );
  });

  it("stays on the mock outbox without credentials", async () => {
    clearCreds();
    const result = await twilioSms().sendSms({ to: "9876543210", body: "Mock message" });

    expect(result.messageId).toBe("mock-twilio-0001");
  });
});

describe("twilio callback signature", () => {
  const params = new URLSearchParams({ MessageSid: "SM123", MessageStatus: "delivered" });

  it("accepts Twilio's signature and rejects a changed payload", () => {
    const signature = twilioSignature("https://example.test/api/webhooks/twilio/sms", params, "token");
    expect(verifyTwilioSignature("https://example.test/api/webhooks/twilio/sms", params, signature, "token")).toBe(
      true,
    );
    expect(
      verifyTwilioSignature(
        "https://example.test/api/webhooks/twilio/sms",
        new URLSearchParams({ MessageSid: "SM999", MessageStatus: "delivered" }),
        signature,
        "token",
      ),
    ).toBe(false);
    expect(verifyTwilioSignature("https://example.test/api/webhooks/twilio/sms", params, null, "token")).toBe(false);
  });
});
