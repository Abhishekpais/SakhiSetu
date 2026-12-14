export type SmsSegmentInfo = {
  charCount: number;
  encoding: "GSM-7" | "UCS-2";
  perSegmentLimit: number;
  segments: number;
  isUnicode: boolean;
};

// Standard GSM-7 basic character set (simplified check for ASCII printable + common GSM symbols).
const GSM7_RE = /^[\x20-\x7E\r\n£¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ¤¡ÄÖÑÜ§¿äöñüà]*$/;

/**
 * Computes SMS character count, encoding (GSM-7 vs UCS-2 Unicode), and segment count.
 * Hindi (Devanagari) and Kannada scripts require UCS-2 (70 chars single / 67 chars multi-part).
 */
export function computeSmsSegments(text: string): SmsSegmentInfo {
  const charCount = Array.from(text).length;
  const isUnicode = !GSM7_RE.test(text);
  const encoding = isUnicode ? "UCS-2" : "GSM-7";
  const singleLimit = isUnicode ? 70 : 160;
  const multiLimit = isUnicode ? 67 : 153;

  if (charCount === 0) {
    return {
      charCount: 0,
      encoding,
      perSegmentLimit: singleLimit,
      segments: 0,
      isUnicode,
    };
  }

  const segments = charCount <= singleLimit ? 1 : Math.ceil(charCount / multiLimit);
  return {
    charCount,
    encoding,
    perSegmentLimit: segments > 1 ? multiLimit : singleLimit,
    segments,
    isUnicode,
  };
}
