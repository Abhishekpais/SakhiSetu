import QRCode from "qrcode";

export function buildUpiUri(input: {
  upiId: string;
  payeeName: string;
  amountRupees?: number;
  note?: string;
}): string {
  const params = new URLSearchParams({
    pa: input.upiId.trim(),
    pn: input.payeeName.trim() || "SakhiSetu SHG",
    cu: "INR",
  });
  if (input.amountRupees && input.amountRupees > 0) {
    params.set("am", input.amountRupees.toFixed(2));
  }
  if (input.note?.trim()) {
    params.set("tn", input.note.trim().slice(0, 50));
  }
  return `upi://pay?${params.toString()}`;
}

export async function generateUpiQrDataUrl(upiUri: string): Promise<string> {
  return QRCode.toDataURL(upiUri, {
    width: 220,
    margin: 2,
    color: {
      dark: "#003629",
      light: "#FFFFFF",
    },
  });
}
