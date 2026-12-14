"use client";

import { useState } from "react";

export function FinalizeBatchForm({
  batchId,
  periodLabel,
  exceedsFunds,
  action,
}: {
  batchId: string;
  periodLabel: string;
  exceedsFunds: boolean;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const [confirmed, setConfirmed] = useState(false);

  return (
    <form
      action={action}
      onSubmit={(e) => {
        if (!confirmed) {
          e.preventDefault();
          return;
        }
        if (
          typeof window !== "undefined" &&
          !window.confirm(
            `Finalize payout batch "${periodLabel}"? Once finalized, amounts are locked permanently and any future fixes must be added as adjustments in a new batch.`,
          )
        ) {
          e.preventDefault();
        }
      }}
      className="flex flex-wrap items-center gap-3 rounded-[10px] border border-marigold/60 bg-gold-soft/40 p-3"
    >
      <input type="hidden" name="batchId" value={batchId} />
      <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
          className="h-4 w-4"
        />
        I confirm the itemized calculations and adjustments for {periodLabel} (locking permanently)
      </label>
      <button
        type="submit"
        disabled={!confirmed || exceedsFunds}
        className="min-h-[40px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-semibold text-white transition-colors hover:bg-teal-dark disabled:cursor-not-allowed disabled:opacity-50"
      >
        Finalize &amp; Lock Batch
      </button>
    </form>
  );
}
