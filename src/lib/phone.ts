/** Accepts 9876543210, 09876543210, 919876543210 or +919876543210. */
export function toE164(raw: string): string {
  const trimmed = raw.replace(/[\s()-]/g, "");
  if (/^\+\d{10,15}$/.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) return `+91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  throw new Error("phone is not a valid Indian mobile number");
}

/** 9876543210 -> 98••••••10, for lists the leader can see. */
export function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 4) return "••••";
  return `${digits.slice(0, 2)}••••••${digits.slice(-2)}`;
}

/** Extracts the last 10 digits of a phone number for consistent matching across formats. */
export function phoneTail10(raw: string): string {
  return raw.replace(/\D/g, "").slice(-10);
}
