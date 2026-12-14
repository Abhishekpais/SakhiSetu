/** Formats a Date or ISO string as DD/MM/YYYY (Indian standard). */
export function formatDateIN(value: Date | string | null | undefined): string {
  if (!value) return "—";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

/** Masks a bank account number to XXXX1234 (last 4 digits only). */
export function maskBankAccount(raw: string | null | undefined): string {
  const clean = (raw ?? "").trim();
  if (!clean) return "XXXX";
  const digits = clean.replace(/\s+/g, "");
  if (digits.length <= 4) return `XXXX${digits}`;
  return `XXXX${digits.slice(-4)}`;
}
