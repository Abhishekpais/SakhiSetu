"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { flushQueue, QUEUE_EVENT } from "@/lib/offline-queue";

/** Drains this user's offline queue when the phone reconnects, and every half minute. */
export function QueueSync({ ownerId }: { ownerId: string }) {
  const router = useRouter();

  useEffect(() => {
    let busy = false;
    async function run() {
      if (busy || !navigator.onLine) return;
      busy = true;
      try {
        const sent = await flushQueue(ownerId);
        if (sent > 0) {
          router.refresh();
        }
      } finally {
        busy = false;
      }
    }
    void run();
    window.addEventListener("online", run);
    window.addEventListener(QUEUE_EVENT, run);
    const timer = window.setInterval(run, 30_000);
    return () => {
      window.removeEventListener("online", run);
      window.removeEventListener(QUEUE_EVENT, run);
      window.clearInterval(timer);
    };
  }, [ownerId, router]);

  return null;
}
