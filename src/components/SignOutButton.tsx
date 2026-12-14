"use client";

import { useState } from "react";
import { logoutAction } from "@/app/actions/auth";

export function SignOutButton({
  label,
  confirmMessage,
  cancelLabel,
  confirmLabel,
  variant = "rail",
}: {
  label: string;
  confirmMessage: string;
  cancelLabel: string;
  confirmLabel: string;
  variant?: "rail" | "pill";
}) {
  const [confirming, setConfirming] = useState(false);

  async function handleConfirmSignOut() {
    try {
      sessionStorage.clear();
      // Clear cached Sakhi conversation/UI keys on sign out without crashing if storage is unavailable.
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("sakhi_chat") || key.startsWith("sakhi_user")) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors in restricted contexts.
    }
    await logoutAction();
  }

  if (confirming) {
    return (
      <div
        role="alertdialog"
        aria-label={confirmMessage}
        className="rounded-[8px] border border-amber-400 bg-amber-50 p-2.5 text-xs text-ink"
      >
        <p className="mb-2 font-semibold">{confirmMessage}</p>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => void handleConfirmSignOut()}
            className="flex-1 rounded-[6px] bg-red-600 px-2.5 py-1.5 font-bold text-white hover:bg-red-700"
          >
            {confirmLabel}
          </button>
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="flex-1 rounded-[6px] border border-line bg-white px-2.5 py-1.5 font-semibold text-ink hover:bg-surface-low"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      className={
        variant === "rail"
          ? "min-h-[40px] w-full rounded-[8px] border border-line bg-card px-3 text-sm font-semibold text-ink transition-colors duration-[120ms] hover:bg-surface-low"
          : "min-h-[40px] rounded-full border border-line bg-card px-3.5 text-sm font-semibold text-ink transition-colors duration-[120ms] hover:bg-surface-low"
      }
    >
      {label}
    </button>
  );
}
