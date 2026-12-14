"use client";

import { useCallback, useEffect, useState } from "react";
import QRCode from "qrcode";
import { Card, inputClass } from "@/components/ui";
import { formatRupees } from "@/lib/money";

export function MemberDepositPanel({
  shgName,
  bankName,
  bankAccountHolder,
  bankAccount,
  bankIfsc,
  upiId,
  poolTotalPaise,
  initialQrDataUrl,
  submitAction,
}: {
  shgName: string;
  bankName: string;
  bankAccountHolder: string;
  bankAccount: string;
  bankIfsc: string;
  upiId: string;
  poolTotalPaise: number;
  initialQrDataUrl: string | null;
  submitAction: (formData: FormData) => void | Promise<void>;
}) {
  const [amount, setAmount] = useState("500");
  const [method, setMethod] = useState<"UPI_QR" | "BANK_TRANSFER">("UPI_QR");
  const [qrUrl, setQrUrl] = useState<string | null>(initialQrDataUrl);
  const [liveBank, setLiveBank] = useState({
    shgName,
    bankName,
    bankAccountHolder,
    bankAccount,
    bankIfsc,
    upiId,
    poolTotalPaise,
  });

  useEffect(() => {
    setLiveBank({
      shgName,
      bankName,
      bankAccountHolder,
      bankAccount,
      bankIfsc,
      upiId,
      poolTotalPaise,
    });
  }, [shgName, bankName, bankAccountHolder, bankAccount, bankIfsc, upiId, poolTotalPaise]);

  const refreshLiveBank = useCallback(async () => {
    if (typeof document !== "undefined" && document.hidden) return;
    try {
      const res = await fetch("/api/shg/bank", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as {
        ok?: boolean;
        shg?: {
          name: string;
          bankName: string;
          bankAccountHolder: string;
          bankAccount: string;
          bankIfsc: string;
          upiId: string;
        };
        poolTotalPaise?: number;
      };
      if (json.ok && json.shg) {
        setLiveBank({
          shgName: json.shg.name,
          bankName: json.shg.bankName,
          bankAccountHolder: json.shg.bankAccountHolder,
          bankAccount: json.shg.bankAccount,
          bankIfsc: json.shg.bankIfsc,
          upiId: json.shg.upiId,
          poolTotalPaise: json.poolTotalPaise ?? poolTotalPaise,
        });
      }
    } catch {
      // Ignore offline/network errors gracefully.
    }
  }, [poolTotalPaise]);

  useEffect(() => {
    void refreshLiveBank();
    const onFocus = () => void refreshLiveBank();
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => void refreshLiveBank(), 15_000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(timer);
    };
  }, [refreshLiveBank]);

  const effectiveUpi =
    liveBank.upiId.trim() ||
    `${liveBank.shgName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12)}@upi`;
  const parsedAmount = Number(amount);
  const upiUri = `upi://pay?pa=${encodeURIComponent(effectiveUpi)}&pn=${encodeURIComponent(
    liveBank.bankAccountHolder || liveBank.shgName,
  )}&cu=INR${Number.isFinite(parsedAmount) && parsedAmount > 0 ? `&am=${parsedAmount.toFixed(2)}` : ""}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(upiUri, {
      width: 220,
      margin: 2,
      color: { dark: "#003629", light: "#FFFFFF" },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [upiUri]);

  return (
    <Card
      title="Accumulate Money to SHG Bank Account"
      subtitle={`Group savings pool: ${formatRupees(liveBank.poolTotalPaise)} · Scan UPI QR or transfer to the SHG bank account`}
      tone="today"
    >
      <div className="grid gap-5 md:grid-cols-[240px_1fr]">
        <div className="flex flex-col items-center rounded-[12px] border border-line bg-white p-4 text-center">
          {qrUrl ? (
            <img
              src={qrUrl}
              alt={`UPI QR code for ${liveBank.shgName}`}
              className="h-44 w-44 rounded-[8px] border border-line"
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center rounded-[8px] bg-surface-low text-xs text-muted">
              Generating QR...
            </div>
          )}
          <p className="mt-2 font-mono text-xs font-semibold text-teal">{effectiveUpi}</p>
          <p className="mt-0.5 text-xs text-muted">Scan with any UPI app (GPay / PhonePe / BHIM)</p>
          <button
            type="button"
            onClick={() => void refreshLiveBank()}
            className="mt-2 text-xs font-semibold text-teal underline"
          >
            Refresh bank & QR
          </button>
        </div>

        <div className="space-y-4">
          <div className="grid gap-2 rounded-[10px] border border-line bg-white p-3 text-sm sm:grid-cols-2">
            <div>
              <span className="text-xs text-muted">Account Holder</span>
              <p className="font-semibold text-ink">{liveBank.bankAccountHolder || liveBank.shgName}</p>
            </div>
            <div>
              <span className="text-xs text-muted">Bank Name</span>
              <p className="font-semibold text-ink">{liveBank.bankName || "SHG Group Bank"}</p>
            </div>
            <div>
              <span className="text-xs text-muted">Account Number</span>
              <p className="font-mono font-semibold text-ink">{liveBank.bankAccount}</p>
            </div>
            <div>
              <span className="text-xs text-muted">IFSC Code</span>
              <p className="font-mono font-semibold text-ink">{liveBank.bankIfsc}</p>
            </div>
          </div>

          <form action={submitAction} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Contribution Amount (₹)</span>
                <input
                  name="amount"
                  type="number"
                  min={1}
                  step="1"
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Payment Method</span>
                <select
                  name="method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as "UPI_QR" | "BANK_TRANSFER")}
                  className={inputClass}
                >
                  <option value="UPI_QR">UPI QR Scan</option>
                  <option value="BANK_TRANSFER">Bank Transfer (NEFT / IMPS)</option>
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">UTR / Transaction Reference</span>
                <input
                  name="reference"
                  placeholder="e.g. UPI-432198"
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-semibold text-ink">Note (Optional)</span>
                <input
                  name="note"
                  placeholder="Weekly savings / group pool"
                  className={inputClass}
                />
              </label>
            </div>

            <button
              type="submit"
              className="min-h-[48px] w-full rounded-[8px] border border-teal bg-teal px-4 font-bold text-white transition-colors hover:bg-teal-dark"
            >
              Confirm Deposit to SHG Bank
            </button>
          </form>
        </div>
      </div>
    </Card>
  );
}
