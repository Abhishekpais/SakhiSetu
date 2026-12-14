/**
 * Speaking for Sakhi. The server route /api/voice/speak uses the Sarvam adapter;
 * when it has no key (mock mode) or fails, the device's own speech synthesis
 * reads the same words, so there is always a voice.
 *
 * Only imported by client components: everything below touches the DOM.
 */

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

/** One utterance is short: the route trims to 400 characters. */
const CHUNK = 300;

let generation = 0;
let audio: HTMLAudioElement | null = null;
let activeFetch: AbortController | null = null;
const pending = new Set<(ok: boolean) => void>();

function settle(ok: boolean) {
  for (const resolve of [...pending]) resolve(ok);
  pending.clear();
}

/** Stops whatever is playing and releases anyone waiting on it. */
export function stopSpeech() {
  generation += 1;
  if (activeFetch) {
    activeFetch.abort();
    activeFetch = null;
  }
  if (audio) {
    try {
      audio.pause();
    } catch {
      // Already finished.
    }
    audio.src = "";
    audio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  settle(false);
}

function chunkText(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const parts: string[] = [];
  let rest = clean;
  while (rest.length > CHUNK) {
    const head = rest.slice(0, CHUNK);
    let cut = -1;
    for (const end of [". ", "? ", "! ", "। ", "; ", ", ", " "]) {
      const at = head.lastIndexOf(end);
      if (at > CHUNK * 0.35) {
        cut = at + end.length;
        break;
      }
    }
    if (cut <= 0) cut = CHUNK;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

async function fetchSpeech(text: string, locale: string, signal: AbortSignal): Promise<Blob | null> {
  try {
    const res = await fetch("/api/voice/speak", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text, locale }),
      signal,
    });
    if (!res.ok || !res.headers.get("content-type")?.includes("audio")) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

function play(blob: Blob, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const element = new Audio(url);
    audio = element;
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      pending.delete(finish);
      URL.revokeObjectURL(url);
      if (audio === element) audio = null;
      resolve(ok && token === generation);
    };
    pending.add(finish);
    element.onended = () => finish(true);
    element.onerror = () => finish(false);
    element.play().catch(() => finish(false));
  });
}

function speakOnDevice(text: string, locale: string, token: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      resolve(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = SPEECH_LANG[locale] ?? "en-IN";
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      pending.delete(finish);
      resolve(ok && token === generation);
    };
    pending.add(finish);
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    window.speechSynthesis.speak(utterance);
  });
}

/**
 * Reads the text aloud, sentence by sentence. Resolves when the last chunk
 * ends, or as soon as anything calls stopSpeech().
 */
export async function speak(text: string, locale = "en"): Promise<void> {
  stopSpeech();
  const token = generation;
  const parts = chunkText(text);

  for (let index = 0; index < parts.length; index += 1) {
    if (token !== generation) return;
    const part = parts[index];
    if (!part) continue;
    const controller = new AbortController();
    activeFetch = controller;
    const blob = await fetchSpeech(part, locale, controller.signal);
    if (activeFetch === controller) activeFetch = null;
    if (token !== generation || controller.signal.aborted) return;
    if (!blob) {
      // No key or no audio: the device reads the rest in one go.
      await speakOnDevice(parts.slice(index).join(" "), locale, token);
      return;
    }
    const played = await play(blob, token);
    if (!played) return;
  }
}

const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "BUTTON",
  "SVG",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "CODE",
]);

/**
 * The visible words of the page: headings, labels and numbers inside <main>,
 * with controls and hidden text left out. Capped so one tap cannot read for
 * minutes.
 */
export function readablePageText(max = 6000): string {
  if (typeof document === "undefined") return "";
  const root = document.getElementById("main") ?? document.querySelector("main");
  if (!root) return "";

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const element = node as HTMLElement;
        if (SKIP_TAGS.has(element.tagName)) return NodeFilter.FILTER_REJECT;
        if (element.getAttribute("aria-hidden") === "true") return NodeFilter.FILTER_REJECT;
        if (element.hidden) return NodeFilter.FILTER_REJECT;
        const style = window.getComputedStyle(element);
        if (style.display === "none" || style.visibility === "hidden") return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const bits: string[] = [];
  while (walker.nextNode()) {
    const value = walker.currentNode.textContent?.replace(/\s+/g, " ").trim();
    if (value) bits.push(value);
  }

  const text = bits.join(" ").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(" ", max);
  return text.slice(0, cut > 0 ? cut : max).trim();
}
