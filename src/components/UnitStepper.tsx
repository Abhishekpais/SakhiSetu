"use client";

import { useState } from "react";
import { enqueueUpdate } from "@/lib/offline-queue";
import { AudioButton } from "./AudioButton";

/** One number, big buttons, and the value read back before it is saved. */
export function UnitStepper({
  ownerId,
  orderId,
  clientId,
  max,
  ratePaise,
  locale,
  labels,
  submit,
}: {
  ownerId: string;
  orderId: string;
  clientId: string;
  max: number;
  ratePaise: number;
  locale: string;
  labels: {
    question: string;
    readBackTemplate: string;
    unit: string;
    save: string;
    decrease: string;
    increase: string;
    amount: string;
    queued: string;
  };
  submit: (formData: FormData) => void | Promise<void>;
}) {
  const [units, setUnits] = useState(Math.min(1, Math.max(1, max)));
  const [queued, setQueued] = useState(false);
  const [activeClientId, setActiveClientId] = useState(clientId);
  const amount = units * ratePaise;
  const formatted = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(amount / 100);
  const readBack = labels.readBackTemplate
    .replace("{units}", String(units))
    .replace("{unit}", labels.unit)
    .replace("{amount}", `₹${formatted}`);

  return (
    <form
      action={submit}
      className="space-y-4"
      onSubmit={(event) => {
        if (navigator.onLine) return;
        event.preventDefault();
        enqueueUpdate({ ownerId, orderId, units, clientId: activeClientId });
        setActiveClientId(
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `${clientId}-${Date.now()}`,
        );
        setQueued(true);
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="clientId" value={activeClientId} />
      <input type="hidden" name="units" value={units} />

      <p className="text-lg font-semibold text-ink">{labels.question}</p>

      <div className="flex items-center justify-center gap-4">
        <button
          type="button"
          aria-label={labels.decrease}
          onPointerDown={(e) => {
            e.preventDefault();
            setUnits((value) => Math.max(1, value - 1));
          }}
          onClick={(e) => {
            if (e.detail === 0) setUnits((value) => Math.max(1, value - 1));
          }}
          className="flex h-14 w-14 items-center justify-center rounded-[8px] border border-teal bg-white text-2xl font-bold text-teal hover:bg-surface-low active:bg-surface-container"
        >
          −
        </button>
        <input
          type="number"
          min={1}
          max={max}
          value={units}
          aria-label={labels.question}
          onChange={(e) => {
            const parsed = Number.parseInt(e.target.value, 10);
            if (Number.isNaN(parsed)) {
              setUnits(1);
            } else {
              setUnits(Math.min(max, Math.max(1, parsed)));
            }
          }}
          className="font-display h-14 w-24 rounded-[8px] border border-line bg-white text-center text-3xl font-bold tabular-nums text-ink focus:border-teal focus:outline-none"
        />
        <button
          type="button"
          aria-label={labels.increase}
          onPointerDown={(e) => {
            e.preventDefault();
            setUnits((value) => Math.min(max, value + 1));
          }}
          onClick={(e) => {
            if (e.detail === 0) setUnits((value) => Math.min(max, value + 1));
          }}
          className="flex h-14 w-14 items-center justify-center rounded-[8px] border border-teal bg-white text-2xl font-bold text-teal hover:bg-surface-low active:bg-surface-container"
        >
          +
        </button>
      </div>

      <div className="rounded-card border-2 border-line bg-[#f6f0e5] p-3">
        <p className="text-base font-semibold text-ink">{readBack}</p>
        <p className="text-sm text-muted">{`${labels.amount}: ₹${formatted}`}</p>
        <div className="mt-2">
          <AudioButton text={readBack} locale={locale} label="Listen" />
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          className="inline-flex min-h-[64px] items-center gap-2 rounded-card border-2 border-teal bg-teal px-6 text-lg font-bold text-white"
        >
          <span aria-hidden="true">✔</span>
          {labels.save}
        </button>
      </div>

      {queued ? (
        <p role="status" className="text-sm font-semibold text-warning">
          {labels.queued}
        </p>
      ) : null}
    </form>
  );
}
