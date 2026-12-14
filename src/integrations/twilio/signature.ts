import { createHmac, timingSafeEqual } from "node:crypto";

/** Twilio signs: full URL + sorted (key + value) pairs, HMAC-SHA1, base64. */
export function twilioSignature(url: string, params: URLSearchParams, authToken: string): string {
  const sorted = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const data = url + sorted.map(([key, value]) => `${key}${value}`).join("");
  return createHmac("sha1", authToken).update(data).digest("base64");
}

export function verifyTwilioSignature(
  url: string,
  params: URLSearchParams,
  signature: string | null,
  authToken: string,
): boolean {
  if (!signature || !authToken) return false;
  const expected = Buffer.from(twilioSignature(url, params, authToken));
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
