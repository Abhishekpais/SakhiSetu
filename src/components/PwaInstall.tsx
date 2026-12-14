"use client";

import { useEffect, useState } from "react";

type InstallPrompt = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/**
 * Registers the service worker and offers the browser's install prompt. The
 * worker is production-only: in dev it would cache hashed chunks and serve
 * stale code while you edit.
 */
export function PwaInstall({ label }: { label: string }) {
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    function onPrompt(event: Event) {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    }
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!prompt) return null;

  return (
    <button
      type="button"
      onClick={async () => {
        await prompt.prompt();
        setPrompt(null);
      }}
      className="fixed bottom-4 right-4 z-40 flex min-h-[48px] items-center gap-2 rounded-pill border-2 border-teal bg-teal px-4 text-sm font-bold text-white shadow-lg"
    >
      <span aria-hidden="true">⤓</span>
      {label}
    </button>
  );
}
