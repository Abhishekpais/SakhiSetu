/**
 * Money is ALWAYS integer paise. No floats anywhere in the money path.
 * Display uses Indian digit grouping, e.g. ₹1,23,456.50
 */

export function assertPaise(value: number, label = "amount"): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer number of paise`);
  }
  return value;
}

/** Parse a rupee string typed by a human ("1,20,000.50") into integer paise. */
export function rupeesToPaise(input: string | number): number {
  if (typeof input === "number") {
    if (!Number.isFinite(input) || input < 0) throw new Error("invalid rupees");
    return Math.round(input * 100);
  }
  const cleaned = input.replace(/[₹,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) throw new Error("invalid rupees");
  const [whole, frac = ""] = cleaned.split(".");
  const paise = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  if (!Number.isSafeInteger(paise)) throw new Error("amount too large");
  return paise;
}

/** "12345650" paise -> "1,23,456.50" */
export function formatPaise(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, "0");
  const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(whole);
  return `${negative ? "-" : ""}${grouped}.${frac}`;
}

/** "₹1,23,456.50" */
export function formatRupees(paise: number): string {
  return `₹${formatPaise(paise)}`;
}

/** Whole-rupee display for compact cards ("₹1,23,457"). */
export function formatRupeesShort(paise: number): string {
  const whole = Math.round(paise / 100);
  return `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(whole)}`;
}

const SPOKEN_LOCALE: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  te: "te-IN",
};

/** Text read aloud for an amount: "one lakh twenty three thousand rupees and fifty paise" */
export function speakAmount(paise: number, locale = "en"): string {
  const whole = Math.floor(paise / 100);
  const frac = paise % 100;
  const nf = new Intl.NumberFormat(SPOKEN_LOCALE[locale] ?? "en-IN", {
    maximumFractionDigits: 0,
  });
  const rupeesWord = locale === "en" ? (whole === 1 ? "rupee" : "rupees") : "rupees";
  const base = `${nf.format(whole)} ${rupeesWord}`;
  return frac === 0 ? base : `${base} ${frac} paise`;
}

/** Percentage of an integer amount, rounded half up, integer paise out. */
export function percentOf(amountPaise: number, pct: number): number {
  assertPaise(amountPaise);
  if (!Number.isFinite(pct) || pct < 0) throw new Error("invalid percentage");
  return Math.round((amountPaise * pct) / 100);
}
