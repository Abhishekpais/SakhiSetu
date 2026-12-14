"use client";

import { useState, type ReactNode } from "react";
import { enqueueUpdate } from "@/lib/offline-queue";

/**
 * A server-action form that keeps the submission on the phone when the network
 * is down. Online submissions are untouched, so the hidden inputs stay.
 */
export function OfflineTaskForm({
  submit,
  ownerId,
  orderId,
  units,
  clientId,
  queuedLabel,
  className,
  children,
}: {
  submit: (formData: FormData) => void | Promise<void>;
  ownerId: string;
  orderId: string;
  units: number;
  clientId: string;
  queuedLabel: string;
  className?: string;
  children: ReactNode;
}) {
  const [queued, setQueued] = useState(false);

  return (
    <form
      action={submit}
      className={className}
      onSubmit={(event) => {
        if (navigator.onLine) return;
        event.preventDefault();
        enqueueUpdate({ ownerId, orderId, units, clientId });
        setQueued(true);
      }}
    >
      <input type="hidden" name="orderId" value={orderId} />
      <input type="hidden" name="units" value={units} />
      <input type="hidden" name="clientId" value={clientId} />
      {children}
      {queued ? (
        <p role="status" className="mt-2 text-sm font-semibold text-warning">
          {queuedLabel}
        </p>
      ) : null}
    </form>
  );
}
