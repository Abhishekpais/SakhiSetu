import type { SmsAdapter } from "./index";

let seq = 0;

/**
 * Stand-in used when Twilio is unconfigured. It keeps a counter for stable ids
 * and never retains the recipient or the message.
 */
export const mockSms: SmsAdapter = {
  mode: "mock",
  async sendSms() {
    seq += 1;
    return { messageId: `mock-twilio-${String(seq).padStart(4, "0")}` };
  },
};

export function resetMockSms(): void {
  seq = 0;
}
