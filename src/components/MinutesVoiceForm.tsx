"use client";

import { useRef, useState } from "react";
import { AudioButton } from "@/components/AudioButton";

const SPEECH_LANG: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  te: "te-IN",
};

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function MinutesVoiceForm({
  orderId,
  locale,
  action,
  labels,
  inputClass,
}: {
  orderId: string;
  locale: string;
  action: (formData: FormData) => Promise<void>;
  labels: {
    title: string;
    body: string;
    consent: string;
    save: string;
    listen: string;
  };
  inputClass: string;
}) {
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  function toggleMic() {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setVoiceError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceError("Voice input is not supported in this browser. Please type the minutes below.");
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = SPEECH_LANG[locale] ?? "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
        if (!transcript) {
          setVoiceError("No clear speech detected. Please try again.");
          return;
        }
        setText((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError("Microphone permission was denied. Allow mic access or type below.");
        } else if (event.error === "no-speech") {
          setVoiceError("No speech detected. Speak clearly near the mic.");
        } else {
          setVoiceError(`Voice input error (${event.error ?? "unknown"}).`);
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError("Could not start microphone.");
    }
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="orderId" value={orderId} />
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={toggleMic}
          className={`inline-flex min-h-[44px] items-center gap-2 rounded-pill border-2 px-4 text-sm font-bold transition-colors ${
            listening
              ? "border-danger bg-danger-soft text-danger"
              : "border-teal bg-teal text-white hover:bg-teal-dark"
          }`}
        >
          <span aria-hidden="true">{listening ? "⏹" : "🎙"}</span>
          <span>{listening ? "Stop mic" : "Speak minutes"}</span>
        </button>
        {text.trim() ? <AudioButton text={text} locale={locale} label={labels.listen} /> : null}
      </div>
      {voiceError ? <p className="text-sm text-danger">{voiceError}</p> : null}
      <textarea
        name="text"
        rows={3}
        required
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-label={labels.title}
        className={inputClass}
        placeholder={labels.body}
      />
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" name="consent" defaultChecked className="h-5 w-5" />
        {labels.consent}
      </label>
      <button type="submit" className="min-h-[44px] rounded-card border-2 border-teal bg-white px-4 font-semibold text-teal">
        {labels.save}
      </button>
    </form>
  );
}
