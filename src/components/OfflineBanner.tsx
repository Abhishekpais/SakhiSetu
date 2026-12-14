"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { flushQueue, QUEUE_EVENT, queueLengthFor } from "@/lib/offline-queue";

/** Shows when the phone loses the network or has queued offline updates waiting to sync. */
export function OfflineBanner({ message, ownerId }: { message: string; ownerId: string }) {
  const router = useRouter();
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    function refresh() {
      setQueued(queueLengthFor(ownerId));
    }
    function update() {
      setOffline(!window.navigator.onLine);
      refresh();
    }
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    window.addEventListener(QUEUE_EVENT, refresh);
    const timer = window.setInterval(refresh, 15000);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      window.removeEventListener(QUEUE_EVENT, refresh);
      window.clearInterval(timer);
    };
  }, [ownerId]);

  if (!offline && queued === 0) return null;

  async function handleSyncNow() {
    if (syncing || !navigator.onLine) return;
    setSyncing(true);
    try {
      const sent = await flushQueue(ownerId);
      setQueued(queueLengthFor(ownerId));
      if (sent > 0) router.refresh();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-warning bg-[#fdf1e0] px-4 py-2 text-sm font-semibold text-ink"
    >
      <span>
        <span aria-hidden="true">⇅</span>{" "}
        {offline ? message : `${queued} offline update(s) ready to sync`}
        {offline && queued > 0 ? <span> ({queued} queued)</span> : null}
      </span>
      {!offline && queued > 0 ? (
        <button
          type="button"
          onClick={() => void handleSyncNow()}
          disabled={syncing}
          className="rounded-md border border-teal bg-teal px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-dark disabled:opacity-60"
        >
          {syncing ? "Syncing..." : "Sync now"}
        </button>
      ) : null}
    </div>
  );
}
