/**
 * Deterministic fallback grammar & punctuation cleanup when AI is offline.
 * Works across Latin, Devanagari, Kannada, and other Unicode scripts.
 */
export function fixBasicGrammar(text: string): string {
  let clean = text
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\s+([,.;!?।])/g, "$1")
    .replace(/([,.;!?।])(?=[^\s0-9])/g, "$1 ")
    .replace(/\s+/g, " ")
    .trim();

  if (!clean) return "";

  clean = clean.replace(
    /(^|[.!?]\s+)([a-z])/g,
    (_, prefix: string, ch: string) => `${prefix}${ch.toUpperCase()}`,
  );

  if (!/[.!?।]$/.test(clean)) {
    const hasDevanagari = /[\u0900-\u097F]/.test(clean);
    clean = `${clean}${hasDevanagari ? "।" : "."}`;
  }
  return clean;
}
