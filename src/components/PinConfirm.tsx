"use client";

import { useState } from "react";

/**
 * Money actions and approvals re-ask the PIN even inside a live session.
 * The PIN field starts folded away so it is a deliberate step, and it is
 * never prefilled, echoed, or stored.
 */
export function PinConfirm({
  label,
  digits,
  note,
  variant = "primary",
  confirmLabel,
}: {
  label: string;
  digits: number;
  note?: string;
  variant?: "primary" | "danger";
  confirmLabel?: string;
}) {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`inline-flex min-h-[48px] items-center gap-2 rounded-card border-2 px-4 font-semibold ${
          variant === "danger"
            ? "border-danger bg-danger text-white"
            : "border-teal bg-teal text-white"
        }`}
      >
        <span aria-hidden="true">⚿</span>
        {label}
      </button>
    );
  }

  return (
    <div className="rounded-card border-2 border-teal bg-[#f4faf9] p-3">
      <p className="text-sm font-semibold text-ink">{note ?? "Enter your PIN to confirm."}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input
          name="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d*"
          maxLength={digits}
          required
          aria-label={`${digits}-digit PIN`}
          className="h-12 w-40 rounded-card border-2 border-line bg-white px-3 text-lg tracking-[0.3em] text-ink"
        />
        <button
          type="submit"
          className={`inline-flex min-h-[48px] items-center gap-2 rounded-card border-2 px-4 font-semibold text-white ${
            variant === "danger" ? "border-danger bg-danger" : "border-teal bg-teal"
          }`}
        >
          {confirmLabel ?? "Confirm"}
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="inline-flex min-h-[48px] items-center rounded-card border-2 border-line bg-white px-3 text-sm font-semibold text-muted"
        >
          Cancel
        </button>
      </div>
      <p className="mt-2 text-xs text-muted">We never show, say or log your PIN.</p>
    </div>
  );
}
