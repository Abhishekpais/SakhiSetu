"use client";

import { useEffect, useRef, useState } from "react";
import { speak, stopSpeech } from "@/lib/speech";

/**
 * Every button in the member portal carries an audio button. Uses the shared
 * speech coordinator so rapid taps or switching buttons never overlap voices.
 */
export function AudioButton({
  text,
  locale = "en",
  label,
  compact = false,
}: {
  text: string;
  locale?: string;
  label?: string;
  compact?: boolean;
}) {
  const [speaking, setSpeaking] = useState(false);
  const speakingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (speakingRef.current) {
        stopSpeech();
      }
    };
  }, []);

  async function handlePress() {
    if (speakingRef.current) {
      stopSpeech();
      speakingRef.current = false;
      setSpeaking(false);
      return;
    }

    speakingRef.current = true;
    setSpeaking(true);
    try {
      await speak(text, locale);
    } finally {
      speakingRef.current = false;
      if (mountedRef.current) {
        setSpeaking(false);
      }
    }
  }

  return (
    <button
      type="button"
      onClick={handlePress}
      aria-label={label ?? "Listen to this text"}
      aria-pressed={speaking}
      className={`inline-flex items-center justify-center gap-1 rounded-pill border-2 border-teal bg-white font-semibold text-teal transition-colors duration-[100ms] hover:bg-[#eef5f3] active:bg-[#dcebe6] ${
        compact ? "h-10 min-w-10 px-2.5 text-sm" : "min-h-[44px] px-3.5"
      }`}
    >
      <span aria-hidden="true">{speaking ? "◼" : "🔊"}</span>
      {compact ? null : <span>{label ?? "Listen"}</span>}
    </button>
  );
}
