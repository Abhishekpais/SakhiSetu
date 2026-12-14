"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

/**
 * Reusable browser Web Speech API hook for dictating text in any supported language.
 */
export function useSpeechInput(options: {
  lang: string;
  onTranscript: (transcript: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const onTranscriptRef = useRef(options.onTranscript);
  onTranscriptRef.current = options.onTranscript;

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore cleanup errors
      }
    };
  }, []);

  const toggle = useCallback(() => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    setError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Voice input is not supported in this browser. Please type your message below.");
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = options.lang || "en-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognitionRef.current = recognition;

      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? "";
        if (!transcript) {
          setError("No clear speech was detected. Please try again or type below.");
          return;
        }
        onTranscriptRef.current(transcript);
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setError(
            "Microphone permission was denied. Allow mic access in your browser settings or type below.",
          );
        } else if (event.error === "no-speech") {
          setError("No speech detected. Speak clearly near the mic or type below.");
        } else {
          setError(`Voice recognition error (${event.error}). You can type your message below.`);
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setError("Could not start microphone. Please type your message below.");
    }
  }, [listening, options.lang]);

  return { listening, error, setError, toggle };
}
