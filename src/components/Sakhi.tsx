"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  sakhiAction,
  type SakhiActionView,
  type SakhiConfirmAction,
  type SakhiReply,
  type SakhiStepView,
  type SakhiTacticView,
} from "@/app/actions/sakhi";
import {
  dispatchSakhiClearHighlight,
  dispatchSakhiHighlight,
  SakhiSpotlight,
} from "@/components/SakhiSpotlight";
import { readablePageText, speak, stopSpeech } from "@/lib/speech";

export type SakhiLabels = {
  name: string;
  welcome: string;
  placeholder: string;
  send: string;
  run: string;
  pinOpen: string;
  pinNote: string;
  confirm: string;
  thinking: string;
  close: string;
  cannot: string;
  dragHint: string;
  listen: string;
  stop: string;
  readPage: string;
  voiceOn: string;
  voiceOff: string;
  speaking: string;
  stopped: string;
  readingPage: string;
  pageEmpty: string;
  voiceHint: string;
  micStart: string;
  micStop: string;
  listening: string;
  micUnsupported: string;
  micDenied: string;
  micFailed: string;
  handsFree: string;
  strategyTitle: string;
  sourceLabel: string;
  undo: string;
  suggestions: string[];
};

type Message = {
  id: number;
  role: "user" | "sakhi";
  text: string;
  steps?: SakhiStepView[];
  strategy?: SakhiTacticView[];
  source?: string;
  needsPin?: string;
  confirmAction?: SakhiConfirmAction;
  error?: string;
  action?: SakhiActionView;
};

const FAB = 60;
const PANEL_W = 380;
const SPEECH_LANG: Record<string, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  te: "te-IN",
  mr: "mr-IN",
  bn: "bn-IN",
  gu: "gu-IN",
  ml: "ml-IN",
  pa: "pa-IN",
  or: "or-IN",
  as: "as-IN",
};

// Minimal shape of the browser speech-recognition API (Chrome/Edge/Safari).
type RecognitionResult = { isFinal: boolean; 0?: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionError = { error?: string };
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: RecognitionError) => void) | null;
  onend: (() => void) | null;
};
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function recognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

/** "read the page", "read this whole page", "पेज पढ़ो", "ಇಡೀ ಪುಟ ಓದು". */
const READ_PAGE = /read\s+(?:me\s+)?(?:the\s+|this\s+|out\s+)*(?:whole\s+|entire\s+|full\s+)?page|(?:page|पेज|पूरा\s*पेज|ಪುಟ|ಇಡೀ\s*ಪುಟ)\s*(?:padho|padhiye|parho|bolo|pado|ओद|पढ़|ಓದು)/i;
const STOP = /^(?:stop|quiet|shush|chup|be quiet|रुको|बंद करो|चुप|ನಿಲ್ಲಿಸಿ|ಸುಮ್ಮನೆ)/i;

/** Keeps the button fully on screen, whatever the window size. */
function clampPosition(x: number, y: number) {
  const maxX = Math.max(8, window.innerWidth - FAB - 8);
  const maxY = Math.max(8, window.innerHeight - FAB - 8);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}

export function Sakhi({ labels, locale = "en" }: { labels: SakhiLabels; locale?: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [nudge, setNudge] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [pin, setPin] = useState("");
  const [voice, setVoice] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [autoListen, setAutoListen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [size, setSize] = useState({ w: 1024, h: 768 });
  const lastCode = useRef("");
  const seq = useRef(0);
  const recognition = useRef<SpeechRecognitionLike | null>(null);
  const stopRequested = useRef(false);
  const autoListenRef = useRef(false);
  const openRef = useRef(false);
  const pendingRef = useRef(false);
  const drag = useRef<{ dx: number; dy: number; moved: boolean; id: number } | null>(null);
  const skipClick = useRef(false);
  const logRef = useRef<HTMLDivElement>(null);
  const pendingConfirmRef = useRef<SakhiConfirmAction | null>(null);

  useEffect(() => {
    const measure = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    measure();
    let saved: { x: number; y: number } | null = null;
    try {
      const raw = window.localStorage.getItem("sakhi.position");
      if (raw) saved = JSON.parse(raw) as { x: number; y: number };
      const savedVoice = window.localStorage.getItem("sakhi.voice");
      if (savedVoice === "off") setVoice(false);
    } catch {
      saved = null;
    }
    setPos(clampPosition(saved?.x ?? window.innerWidth - FAB - 20, saved?.y ?? window.innerHeight - FAB - 96));
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, pending, interim, listening]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  useEffect(() => {
    openRef.current = open;
    if (!open) {
      // Closing the panel ends the conversation, including the microphone.
      stopRequested.current = true;
      recognition.current?.abort();
      recognition.current = null;
      setListening(false);
      setInterim("");
    }
  }, [open]);

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Leaving the page must not leave a voice talking or a microphone open.
  useEffect(
    () => () => {
      stopSpeech();
      recognition.current?.abort();
      recognition.current = null;
    },
    [],
  );

  function remember(next: { x: number; y: number }, persist = true) {
    setPos(next);
    if (!persist) return;
    try {
      window.localStorage.setItem("sakhi.position", JSON.stringify(next));
    } catch {
      // Private mode: the position simply isn't remembered.
    }
  }

  function onPointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (!pos) return;
    drag.current = { dx: event.clientX - pos.x, dy: event.clientY - pos.y, moved: false, id: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const next = clampPosition(event.clientX - state.dx, event.clientY - state.dy);
    if (Math.abs(next.x - (pos?.x ?? 0)) > 3 || Math.abs(next.y - (pos?.y ?? 0)) > 3) state.moved = true;
    remember(next, false);
  }

  function onPointerUp(event: React.PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (state?.moved) {
      if (pos) remember(pos, true);
      skipClick.current = true;
      window.setTimeout(() => {
        skipClick.current = false;
      }, 350);
    }
  }

  function onClick() {
    if (skipClick.current) {
      skipClick.current = false;
      return;
    }
    setOpen((value) => !value);
  }

  function push(message: Omit<Message, "id">) {
    seq.current += 1;
    setMessages((list) => [...list, { ...message, id: seq.current }]);
  }

  async function say(text: string) {
    const clean = text.trim();
    if (!clean) return;
    setSpeaking(true);
    try {
      await speak(clean, locale);
    } finally {
      setSpeaking(false);
    }
  }

  function hush() {
    stopSpeech();
    setSpeaking(false);
  }

  function stopListening() {
    stopRequested.current = true;
    const current = recognition.current;
    recognition.current = null;
    setListening(false);
    setInterim("");
    try {
      current?.abort();
    } catch {
      // Already closed.
    }
  }

  /**
   * Push-to-talk, then hands-free: the microphone opens, the browser streams
   * the words, and the final sentence is sent as if it had been typed.
   */
  function startListening() {
    if (pendingRef.current || recognition.current) return;
    const Ctor = recognitionCtor();
    if (!Ctor) {
      push({ role: "sakhi", text: labels.micUnsupported });
      return;
    }

    // Speaking over her stops her, like interrupting a person.
    hush();
    stopRequested.current = false;

    const rec = new Ctor();
    rec.lang = SPEECH_LANG[locale] ?? "en-IN";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalText = "";

    rec.onstart = () => {
      setListening(true);
      setInterim("");
    };
    rec.onresult = (event) => {
      let draftText = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (!result) continue;
        const transcript = result[0]?.transcript ?? "";
        if (result.isFinal) finalText += transcript;
        else draftText += transcript;
      }
      setInterim((draftText || finalText).trim());
    };
    rec.onerror = (event) => {
      recognition.current = null;
      setListening(false);
      setInterim("");
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        push({ role: "sakhi", text: labels.micDenied });
      } else if (event.error !== "no-speech" && event.error !== "aborted") {
        push({ role: "sakhi", text: labels.micFailed });
      }
    };
    rec.onend = () => {
      recognition.current = null;
      setListening(false);
      setInterim("");
      const text = finalText.trim();
      if (stopRequested.current || !text) return;
      submit({ text });
    };

    recognition.current = rec;
    setListening(true);
    setInterim("");
    try {
      rec.start();
    } catch {
      recognition.current = null;
      setListening(false);
    }
  }

  function toggleMic() {
    if (listening || recognition.current) {
      stopListening();
      return;
    }
    setAutoListen(true);
    startListening();
  }

  function toggleHandsFree() {
    const next = !autoListen;
    setAutoListen(next);
    if (next) {
      if (!voice) setVoice(true);
      startListening();
    } else {
      stopListening();
    }
  }

  function toggleVoice() {
    const next = !voice;
    setVoice(next);
    if (!next) hush();
    try {
      window.localStorage.setItem("sakhi.voice", next ? "on" : "off");
    } catch {
      // Not remembered in private mode.
    }
  }

  function readPage() {
    const text = readablePageText();
    if (!text) {
      push({ role: "sakhi", text: labels.pageEmpty });
      return;
    }
    push({ role: "sakhi", text: labels.readingPage });
    void say(text);
  }

  function submit(input: { text?: string; step?: string; pin?: string; confirmKind?: string; confirmPayload?: string }) {
    const text = input.text ?? "";
    if (text) push({ role: "user", text });

    // Voice/text confirmation or cancellation of a pending gated action (e.g. SEND_SMS, START_IVR)
    if (text && !input.confirmKind && pendingConfirmRef.current) {
      const norm = text.trim().toLowerCase().replace(/[.!?।]+$/, "");
      if (/^(?:yes|y|haan|ha|han|confirm|ok|okay|send|karo|bhejo|houdu|hudu|sari|kalsu|kalisu|maadu|madu|ಹೌದು|ಸರಿ|ಕಳಿಸು)$/.test(norm)) {
        const pendingAct = pendingConfirmRef.current;
        pendingConfirmRef.current = null;
        submit({ confirmKind: pendingAct.kind, confirmPayload: pendingAct.payload });
        return;
      }
      if (/^(?:no|n|nahi|na|cancel|stop|mat karo|beda|illa|nillisu|ಬೇಡ|ಇಲ್ಲ|ನಿಲ್ಲಿಸು)$/.test(norm)) {
        pendingConfirmRef.current = null;
        push({ role: "sakhi", text: "Cancelled. Nothing was sent." });
        if (voice) void say("Cancelled. Nothing was sent.");
        return;
      }
    }

    // Said to Sakhi, handled here: the page is in the browser, not the database.
    if (text && READ_PAGE.test(text)) {
      readPage();
      return;
    }
    if (text && STOP.test(text)) {
      hush();
      push({ role: "sakhi", text: labels.stopped });
      return;
    }

    if (!text && !input.step && !input.confirmKind) return;

    const body = new FormData();
    body.set("text", text);
    body.set("code", lastCode.current);
    // The last few turns travel with every question so follow-ups stay in context.
    body.set(
      "history",
      JSON.stringify(
        messages
          .filter((message) => message.text.trim().length > 0 && !message.error)
          .slice(-6)
          .map((message) => ({
            role: message.role === "user" ? "user" : "assistant",
            content: message.text.slice(0, 600),
          })),
      ),
    );
    if (input.step) body.set("step", input.step);
    if (input.pin) body.set("pin", input.pin);
    if (input.confirmKind) body.set("confirmKind", input.confirmKind);
    if (input.confirmPayload) body.set("confirmPayload", input.confirmPayload);

    startTransition(async () => {
      let reply: SakhiReply;
      try {
        reply = await sakhiAction({}, body);
      } catch {
        push({ role: "sakhi", text: labels.cannot, error: "UNEXPECTED" });
        return;
      }
      if (reply.code) lastCode.current = reply.code;
      pendingConfirmRef.current = reply.confirmAction ?? null;
      push({
        role: "sakhi",
        text: reply.text ?? "",
        steps: reply.steps,
        strategy: reply.strategy,
        source: reply.source,
        needsPin: reply.needsPin,
        confirmAction: reply.confirmAction,
        error: reply.error,
        action: reply.action,
      });
      setPin("");
      if (voice && reply.text) {
        void say(reply.text).then(() => {
          // Hands-free: once she has finished answering, the microphone opens
          // again so the conversation continues without touching the screen.
          if (!reply.error && autoListenRef.current && openRef.current) {
            window.setTimeout(() => {
              if (autoListenRef.current && openRef.current) startListening();
            }, 450);
          }
        });
      }
      // Sakhi moves the app itself & triggers spotlight highlights when asked.
      if (reply.action?.clearHighlight) {
        dispatchSakhiClearHighlight();
      }
      if (reply.action?.path) {
        if (reply.action.kind === "done") {
          router.push(reply.action.path);
          router.refresh();
        } else {
          router.push(reply.action.path);
        }
      } else if (!reply.error && reply.steps && reply.steps.length > 0) {
        router.refresh();
      }
      if (reply.action?.highlight) {
        const hl = reply.action.highlight;
        setOpen(false);
        window.setTimeout(() => {
          dispatchSakhiHighlight(hl);
        }, 220);
      }
    });
  }

  function onSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || pending) return;
    if (listening) stopListening();
    setDraft("");
    submit({ text });
  }

  if (!pos) return null;

  const panelLeft = Math.min(Math.max(12, pos.x - PANEL_W + FAB + 8), Math.max(12, size.w - PANEL_W - 12));
  const panelTop =
    pos.y > size.h * 0.55
      ? Math.max(12, pos.y - 470)
      : Math.min(Math.max(12, size.h - 480), pos.y + FAB + 12);

  return (
    <>
      <SakhiSpotlight />
      {!open ? (
        <button
          type="button"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onClick={onClick}
          onPointerEnter={() => setNudge(true)}
          onPointerLeave={() => setNudge(false)}
          aria-label={`${labels.name}: ${labels.dragHint}`}
          title={labels.dragHint}
          style={{ left: pos.x, top: pos.y, width: FAB, height: FAB, touchAction: "none" }}
          className="fixed z-[60] flex flex-col items-center justify-center rounded-full border-2 border-teal bg-teal text-white shadow-xl transition-transform hover:scale-105 active:scale-95"
        >
          <span aria-hidden="true" className="text-xl leading-none">
            ✦
          </span>
          <span className="mt-0.5 text-[10px] font-bold uppercase tracking-wide">{labels.name}</span>
          {nudge ? (
            <span className="absolute -top-2 -right-2 h-3 w-3 animate-pulse rounded-full bg-saffron" aria-hidden="true" />
          ) : null}
        </button>
      ) : (
        <section
          role="dialog"
          aria-label={labels.name}
          style={{ left: panelLeft, top: panelTop, width: Math.min(PANEL_W, size.w - 24) }}
          className="fixed z-[60] flex max-h-[76vh] flex-col overflow-hidden rounded-card border-2 border-teal bg-white shadow-2xl"
        >
          <header className="flex items-center justify-between border-b border-line bg-teal px-3 py-2 text-white">
            <p className="text-sm font-bold">
              ✦ {labels.name}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={labels.close}
              className="min-h-[36px] rounded px-2 text-lg leading-none hover:bg-white/15"
            >
              ×
            </button>
          </header>

          <div className="flex flex-wrap items-center gap-1 border-b border-line bg-[#eef5f3] px-2 py-1.5">
            <button
              type="button"
              onClick={readPage}
              title={labels.readPage}
              className="min-h-[36px] flex-1 rounded-card border-2 border-teal bg-white px-2 text-[11px] font-bold text-teal hover:bg-teal hover:text-white"
            >
              <span aria-hidden="true">🔊</span> {labels.readPage}
            </button>
            <button
              type="button"
              onClick={toggleVoice}
              aria-pressed={voice}
              title={voice ? labels.voiceOn : labels.voiceOff}
              className={`min-h-[36px] rounded-card border-2 px-2 text-[11px] font-bold ${
                voice ? "border-teal bg-teal text-white" : "border-line bg-white text-muted"
              }`}
            >
              <span aria-hidden="true">{voice ? "🕪" : "🔇"}</span> {voice ? labels.voiceOn : labels.voiceOff}
            </button>
            <button
              type="button"
              onClick={toggleHandsFree}
              aria-pressed={autoListen}
              title={labels.handsFree}
              className={`min-h-[36px] rounded-card border-2 px-2 text-[11px] font-bold ${
                autoListen ? "border-teal bg-teal text-white" : "border-line bg-white text-muted"
              }`}
            >
              <span aria-hidden="true">🎧</span> {labels.handsFree}
            </button>
            {speaking ? (
              <button
                type="button"
                onClick={hush}
                className="min-h-[36px] rounded-card border-2 border-danger bg-white px-2 text-[11px] font-bold text-danger"
              >
                <span aria-hidden="true">◼</span> {labels.stop}
              </button>
            ) : null}
          </div>

          <div ref={logRef} aria-live="polite" className="flex-1 space-y-2 overflow-y-auto bg-[#f7faf9] p-3">
            {messages.length === 0 ? (
              <div className="space-y-2 text-sm text-muted">
                <p className="text-base font-medium text-ink">{labels.welcome}</p>
                <p className="text-xs">{labels.voiceHint}</p>
                <div className="grid grid-cols-2 gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => submit({ text: "Any new order has come?" })}
                    className="flex min-h-[48px] items-center gap-1.5 rounded-card border-2 border-teal bg-white px-2.5 text-left text-xs font-bold text-teal hover:bg-[#eef5f3]"
                  >
                    <span aria-hidden="true" className="text-lg">📦</span>
                    <span>Orders</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => submit({ text: "How much money did I earn?" })}
                    className="flex min-h-[48px] items-center gap-1.5 rounded-card border-2 border-teal bg-white px-2.5 text-left text-xs font-bold text-teal hover:bg-[#eef5f3]"
                  >
                    <span aria-hidden="true" className="text-lg">💰</span>
                    <span>Money / Pay</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => submit({ text: "Send SMS" })}
                    className="flex min-h-[48px] items-center gap-1.5 rounded-card border-2 border-teal bg-white px-2.5 text-left text-xs font-bold text-teal hover:bg-[#eef5f3]"
                  >
                    <span aria-hidden="true" className="text-lg">💬</span>
                    <span>Send SMS</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => submit({ text: "Start IVR call" })}
                    className="flex min-h-[48px] items-center gap-1.5 rounded-card border-2 border-teal bg-white px-2.5 text-left text-xs font-bold text-teal hover:bg-[#eef5f3]"
                  >
                    <span aria-hidden="true" className="text-lg">📞</span>
                    <span>IVR Call</span>
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {labels.suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => submit({ text: suggestion })}
                      className="rounded-pill border border-teal bg-white px-2 py-1 text-left text-[11px] font-semibold leading-tight text-teal hover:bg-teal hover:text-white"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {messages.map((message) => (
              <div key={message.id} className={message.role === "user" ? "text-right" : ""}>
                <div
                  className={`inline-block max-w-full whitespace-pre-wrap break-words rounded-card px-3 py-2 text-sm ${
                    message.role === "user"
                      ? "bg-teal text-white"
                      : "border border-line bg-white text-ink"
                  }`}
                >
                  {message.text}
                  {message.error ? (
                    <span className="mt-1 block text-xs font-bold text-danger">{message.error}</span>
                  ) : null}
                </div>

                {message.role === "sakhi" && message.text ? (
                  <div className="mt-1 text-left">
                    <button
                      type="button"
                      onClick={() => void say(message.text)}
                      title={labels.listen}
                      aria-label={labels.listen}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-pill border border-line bg-white px-2 text-[11px] font-semibold text-teal hover:bg-[#eef5f3]"
                    >
                      <span aria-hidden="true">🔊</span> {labels.listen}
                    </button>
                  </div>
                ) : null}

                {message.role === "sakhi" && message.confirmAction ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-card border-2 border-amber-400 bg-amber-50 p-2.5 text-left">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        const act = message.confirmAction!;
                        pendingConfirmRef.current = null;
                        submit({ confirmKind: act.kind, confirmPayload: act.payload });
                      }}
                      className="min-h-[48px] flex-1 rounded-card border-2 border-success bg-success px-3 text-sm font-bold text-white disabled:opacity-60"
                    >
                      ✓ {message.confirmAction.label}
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        pendingConfirmRef.current = null;
                        push({ role: "sakhi", text: "Cancelled. Nothing was sent." });
                      }}
                      className="min-h-[48px] min-w-[96px] rounded-card border-2 border-danger bg-white px-3 text-sm font-bold text-danger disabled:opacity-60"
                    >
                      ✕ Cancel
                    </button>
                  </div>
                ) : null}

                {message.role === "sakhi" && message.action ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2 rounded-card border border-line bg-[#fff5dc] px-2 py-1.5 text-left">
                    <span className="text-[11px] font-bold text-ink">
                      <span aria-hidden="true">↦</span> {message.action.kind === "navigate" ? "" : "✓ "}
                      {message.action.label}
                    </span>
                    {message.action.highlight ? (
                      <button
                        type="button"
                        onClick={() => {
                          const hl = message.action!.highlight!;
                          if (message.action?.path) router.push(message.action.path);
                          setOpen(false);
                          window.setTimeout(() => dispatchSakhiHighlight(hl), 220);
                        }}
                        className="min-h-[30px] rounded-pill border border-amber-500 bg-amber-50 px-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100"
                      >
                        ✦ Highlight
                      </button>
                    ) : null}
                    {message.action.undo ? (
                      <button
                        type="button"
                        onClick={() => router.back()}
                        className="min-h-[30px] rounded-pill border border-teal bg-white px-2 text-[11px] font-bold text-teal"
                      >
                        ↩ {labels.undo}
                      </button>
                    ) : null}
                  </div>
                ) : null}

                {message.role === "sakhi" && message.source ? (
                  <p className="mt-1 text-left text-[10px] text-muted">
                    {labels.sourceLabel.replace("{source}", message.source)}
                  </p>
                ) : null}

                {message.role === "sakhi" && message.strategy?.length ? (
                  <div className="mt-2 rounded-card border border-teal/45 bg-[#eef5f3] p-2 text-left">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-teal">{labels.strategyTitle}</p>
                    <ol className="mt-1 space-y-1.5">
                      {message.strategy.map((tactic, index) => (
                        <li key={tactic.id} className="text-xs leading-snug text-ink">
                          <span className="font-bold">
                            {index + 1}. {tactic.title}
                          </span>
                          <span className="mt-0.5 block text-muted">{tactic.why}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}

                {message.steps?.length ? (
                  <ul className="mt-2 space-y-2 text-left">
                    {message.steps.map((step) => (
                      <li key={step.id} className="rounded-card border border-line bg-white p-2">
                        <p className="text-sm font-semibold text-ink">{step.title}</p>
                        <p className="mt-0.5 text-xs text-muted">{step.why}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                          {step.kind === "do" ? (
                            <button
                              type="button"
                              disabled={pending}
                              onClick={() => submit({ step: step.id })}
                              className="min-h-[36px] rounded-card border-2 border-teal bg-teal px-3 text-xs font-bold text-white disabled:opacity-60"
                            >
                              ▶ {labels.run}
                            </button>
                          ) : null}
                          {step.kind === "money" ? (
                            message.needsPin === step.id ? (
                              <form
                                onSubmit={(event) => {
                                  event.preventDefault();
                                  submit({ step: step.id, pin });
                                }}
                                className="flex flex-wrap items-center gap-2"
                              >
                                <input
                                  value={pin}
                                  onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
                                  type="password"
                                  inputMode="numeric"
                                  autoComplete="off"
                                  maxLength={6}
                                  aria-label={labels.pinNote}
                                  className="h-9 w-28 rounded-card border-2 border-line px-2 tracking-[0.3em]"
                                />
                                <button
                                  type="submit"
                                  disabled={pending || pin.length < 4}
                                  className="min-h-[36px] rounded-card border-2 border-teal bg-teal px-3 text-xs font-bold text-white disabled:opacity-60"
                                >
                                  {labels.confirm}
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => submit({ step: step.id })}
                                className="min-h-[36px] rounded-card border-2 border-teal bg-white px-3 text-xs font-bold text-teal disabled:opacity-60"
                              >
                                ⚿ {labels.pinOpen}
                              </button>
                            )
                          ) : null}
                          {step.kind === "link" ? (
                            <span className="text-xs text-muted">{labels.cannot}</span>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ))}
            {listening ? (
              <p className="text-xs font-semibold text-teal" aria-live="polite">
                ◉ {interim || labels.listening}
              </p>
            ) : null}
            {pending ? <p className="text-xs font-semibold text-muted">{labels.thinking}</p> : null}
            {speaking ? (
              <p className="text-xs font-semibold text-teal" aria-live="polite">
                ◍ {labels.speaking}
              </p>
            ) : null}
          </div>

          <form onSubmit={onSend} className="flex items-end gap-2 border-t border-line p-2">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder={labels.placeholder}
              aria-label={labels.placeholder}
              className="min-h-[42px] flex-1 rounded-card border-2 border-line px-2 text-sm text-ink"
            />
            <button
              type="button"
              onClick={toggleMic}
              disabled={pending}
              aria-pressed={listening}
              aria-label={listening ? labels.micStop : labels.micStart}
              title={listening ? labels.micStop : labels.micStart}
              className={`min-h-[42px] rounded-card border-2 px-3 text-base font-bold disabled:opacity-60 ${
                listening
                  ? "animate-pulse border-danger bg-danger text-white"
                  : "border-teal bg-white text-teal"
              }`}
            >
              <span aria-hidden="true">{listening ? "◼" : "🎙"}</span>
            </button>
            <button
              type="submit"
              disabled={pending || draft.trim().length === 0}
              className="min-h-[42px] rounded-card border-2 border-teal bg-teal px-3 text-sm font-bold text-white disabled:opacity-60"
            >
              {labels.send}
            </button>
          </form>
        </section>
      )}
    </>
  );
}
