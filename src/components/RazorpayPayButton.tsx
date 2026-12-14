"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
    };
  }
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function RazorpayPayButton({
  orderId,
  kind,
  label,
  primary = true,
}: {
  orderId: string;
  kind: "ADVANCE" | "BALANCE";
  label: string;
  primary?: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function handlePay() {
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/payments/razorpay/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, kind }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        paymentId?: string;
        razorpayOrderId?: string;
        amountPaise?: number;
        keyId?: string;
        mode?: string;
        orderCode?: string;
        orderTitle?: string;
        buyerName?: string;
      };
      if (!res.ok || !json.ok || !json.paymentId || !json.razorpayOrderId) {
        setMessage(json.error ?? "Could not start payment.");
        setBusy(false);
        return;
      }

      if (json.mode === "sandbox" && json.keyId) {
        const loaded = await loadRazorpayScript();
        if (loaded && window.Razorpay) {
          const rzp = new window.Razorpay({
            key: json.keyId,
            amount: json.amountPaise,
            currency: "INR",
            name: "SakhiSetu",
            description: `${json.orderCode} · ${kind} (${json.orderTitle})`,
            order_id: json.razorpayOrderId,
            prefill: { name: json.buyerName ?? "Buyer" },
            theme: { color: "#003629" },
            handler: async (response: {
              razorpay_order_id: string;
              razorpay_payment_id: string;
              razorpay_signature: string;
            }) => {
              try {
                const verifyRes = await fetch("/api/payments/razorpay/verify", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    paymentId: json.paymentId,
                    ...response,
                  }),
                });
                const vJson = (await verifyRes.json()) as { ok?: boolean; error?: string };
                if (verifyRes.ok && vJson.ok) {
                  setMessage("Payment verified and recorded.");
                  router.refresh();
                } else {
                  setMessage(vJson.error ?? "Signature verification failed.");
                }
              } catch {
                setMessage("Network error verifying payment.");
              } finally {
                setBusy(false);
              }
            },
            modal: {
              ondismiss: async () => {
                await fetch("/api/payments/razorpay/fail", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ paymentId: json.paymentId, status: "CANCELLED", reason: "Checkout dismissed" }),
                });
                setMessage("Payment cancelled.");
                setBusy(false);
              },
            },
          });
          rzp.on("payment.failed", async (resp) => {
            await fetch("/api/payments/razorpay/fail", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                paymentId: json.paymentId,
                status: "FAILED",
                reason: resp.error?.description ?? "Payment failed",
              }),
            });
            setMessage(resp.error?.description ?? "Payment failed.");
            setBusy(false);
          });
          rzp.open();
          return;
        }
      }

      setMessage("Razorpay Checkout unavailable. Use the instant test button or check network.");
      setBusy(false);
    } catch {
      setMessage("Network error starting payment.");
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        disabled={busy}
        onClick={handlePay}
        className={
          primary
            ? "min-h-[48px] rounded-card border-2 border-teal bg-teal px-4 font-bold text-white disabled:opacity-50"
            : "min-h-[48px] rounded-card border-2 border-teal bg-white px-4 font-bold text-teal disabled:opacity-50"
        }
      >
        {busy ? "Opening Razorpay…" : `${label} (Razorpay Test)`}
      </button>
      {message ? <p className="text-xs font-semibold text-teal">{message}</p> : null}
    </div>
  );
}
