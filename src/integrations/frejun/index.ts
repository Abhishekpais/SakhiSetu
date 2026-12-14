import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { speech } from "@/integrations/sarvam";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { buildOrderedIvrScript } from "@/lib/ivr/xml";
import { toE164 } from "@/lib/phone";

const FREJUN_INITIATE_URL = "https://api.frejun.ai/api/v1/voice/calls/initiate";
const CALL_TIMEOUT_MS = 10_000;
const DEFAULT_PROMPT = "Press 1 to confirm, press 2 to decline.";
const AUDIO_DIR = path.join(os.tmpdir(), "sakhisetu-ivr");
const PROMPT_TEXT_FILE = path.join(AUDIO_DIR, "latest-prompt.txt");
const CONTEXT_FILE = path.join(AUDIO_DIR, "latest-context.json");

export type IvrLocale = "en" | "hi" | "kn";

export type IvrCallContext = {
  commentText: string;
  promptText: string;
  locale: IvrLocale;
  mode?: "vote" | "units";
  callerPhone?: string;
  orderId?: string;
  recordType?: string;
  recordId?: string;
  shgId?: string;
  leaderId?: string;
};

const config = () => ({
  apiKey: (process.env.FREJUN_API_KEY ?? "").trim(),
  fromNumber: (process.env.FREJUN_FROM_NUMBER ?? "").trim(),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? "").trim().replace(/\/+$/, ""),
});

/** True when FreJun credentials and public callback URL are configured. */
export const hasFrejun = (): boolean => {
  const c = config();
  return Boolean(c.apiKey && c.fromNumber && c.publicBaseUrl);
};

export function getPublicBaseUrl(): string {
  return config().publicBaseUrl;
}

export function getWebSocketUrl(): string {
  const base = config().publicBaseUrl;
  if (!base) return "";
  return `${base.replace(/^http/i, "ws")}/ws/ivr`;
}

async function ensureAudioDir(): Promise<void> {
  await fs.mkdir(AUDIO_DIR, { recursive: true });
}

export async function saveLatestCallContext(ctx: IvrCallContext, callId?: string): Promise<void> {
  await ensureAudioDir();
  const writes: Promise<void>[] = [
    fs.writeFile(PROMPT_TEXT_FILE, ctx.promptText.trim() || DEFAULT_PROMPT, "utf8"),
    fs.writeFile(CONTEXT_FILE, JSON.stringify(ctx), "utf8"),
  ];
  if (callId) {
    const safeId = path.basename(callId);
    writes.push(fs.writeFile(path.join(AUDIO_DIR, `call-${safeId}.json`), JSON.stringify(ctx), "utf8"));
  }
  await Promise.all(writes);
}

export async function getCallContextByCallId(callId?: string | null): Promise<IvrCallContext> {
  if (callId) {
    const safeId = path.basename(callId);
    try {
      const raw = await fs.readFile(path.join(AUDIO_DIR, `call-${safeId}.json`), "utf8");
      const parsed = JSON.parse(raw) as Partial<IvrCallContext>;
      const promptText = (parsed.promptText ?? "").trim() || DEFAULT_PROMPT;
      const commentText = (parsed.commentText ?? "").trim() || promptText;
      const locale: IvrLocale =
        parsed.locale === "hi" || parsed.locale === "kn" ? parsed.locale : "en";
      return { ...parsed, commentText, promptText, locale };
    } catch {
      // Fall back to latest-context.json
    }
  }
  return getLatestCallContext();
}

export async function getLatestCallContext(): Promise<IvrCallContext> {
  try {
    const raw = await fs.readFile(CONTEXT_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<IvrCallContext>;
    const promptText = (parsed.promptText ?? "").trim() || DEFAULT_PROMPT;
    const commentText = (parsed.commentText ?? "").trim() || promptText;
    const locale: IvrLocale =
      parsed.locale === "hi" || parsed.locale === "kn" ? parsed.locale : "en";
    return { ...parsed, commentText, promptText, locale };
  } catch {
    const promptText = await getLatestPromptText();
    return { commentText: promptText, promptText, locale: "en" };
  }
}

export async function saveLatestPromptText(promptText: string): Promise<void> {
  await ensureAudioDir();
  await fs.writeFile(PROMPT_TEXT_FILE, promptText.trim() || DEFAULT_PROMPT, "utf8");
}

export async function getLatestPromptText(): Promise<string> {
  try {
    const text = (await fs.readFile(PROMPT_TEXT_FILE, "utf8")).trim();
    return text || DEFAULT_PROMPT;
  } catch {
    return DEFAULT_PROMPT;
  }
}

/** Wraps raw PCM16 mono samples in a standard RIFF/WAV header. */
export function pcm16ToWav(pcmBuffer: Buffer, sampleRate = 8000): Buffer {
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, pcmBuffer]);
}

/** Builds a valid 1-second 8kHz 16-bit mono PCM WAV buffer as an offline fallback. */
function buildFallbackWav(): Buffer {
  const sampleRate = 8000;
  const numSamples = sampleRate;
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  return buffer;
}

/** Extracts raw PCM16 mono samples from a WAV buffer and resamples to targetRate. */
function wavToPcm16(wav: Buffer, targetRate: number): Buffer {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF") {
    return Buffer.alloc(targetRate * 2);
  }
  const sourceRate = wav.readUInt32LE(24) || 22050;
  let offset = 12;
  let dataOffset = 44;
  let dataSize = wav.length - 44;
  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, wav.length - dataOffset);
      break;
    }
    offset += 8 + chunkSize;
  }

  const rawPcm = wav.subarray(dataOffset, dataOffset + dataSize);
  if (sourceRate === targetRate) return Buffer.from(rawPcm);

  const srcSamples = Math.floor(rawPcm.length / 2);
  const dstSamples = Math.max(1, Math.floor((srcSamples * targetRate) / sourceRate));
  const out = Buffer.alloc(dstSamples * 2);
  const ratio = sourceRate / targetRate;

  for (let i = 0; i < dstSamples; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = rawPcm.readInt16LE(Math.min(idx, srcSamples - 1) * 2);
    const s1 = rawPcm.readInt16LE(Math.min(idx + 1, srcSamples - 1) * 2);
    const interp = Math.round(s0 + (s1 - s0) * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, interp)), i * 2);
  }
  return out;
}

/** Generates raw PCM16 mono audio at `sampleRate` Hz for WebSocket streaming. */
export async function generatePcm16Audio(
  text: string,
  locale: IvrLocale = "en",
  sampleRate = 8000,
  mode: "vote" | "units" = "vote",
): Promise<Buffer> {
  try {
    const ordered = buildOrderedIvrScript(text, locale, mode);
    const tts = await speech().synthesize({ text: ordered.slice(0, 500), locale });
    if (tts?.audioBase64) {
      const wav = Buffer.from(tts.audioBase64, "base64");
      return wavToPcm16(wav, sampleRate);
    }
  } catch {
    // Fall back to silence buffer if TTS is unavailable.
  }
  return Buffer.alloc(sampleRate * 2);
}

/**
 * Generates `prompt.wav` in the IVR audio directory using Sarvam TTS when
 * available, falling back to a valid PCM WAV if TTS is unavailable.
 */
export async function generatePromptWav(
  promptText: string,
  locale: IvrLocale = "en",
): Promise<{
  filename: string;
  bytes: number;
  source: "sarvam" | "fallback";
}> {
  await ensureAudioDir();
  const filename = "prompt.wav";
  const filePath = path.join(AUDIO_DIR, filename);

  let audioBuffer: Buffer | null = null;
  let source: "sarvam" | "fallback" = "fallback";

  try {
    const ordered = buildOrderedIvrScript(promptText, locale);
    const tts = await speech().synthesize({ text: ordered, locale });
    if (tts?.audioBase64) {
      audioBuffer = Buffer.from(tts.audioBase64, "base64");
      source = "sarvam";
    }
  } catch {
    // Fall back to local PCM WAV below so the IVR flow never fails.
  }

  if (!audioBuffer) {
    audioBuffer = buildFallbackWav();
  }

  await fs.writeFile(filePath, audioBuffer);
  return { filename, bytes: audioBuffer.length, source };
}

export async function readPromptAudio(filename: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename) return null;
  const filePath = path.join(AUDIO_DIR, safeName);
  try {
    const buffer = await fs.readFile(filePath);
    const contentType = safeName.endsWith(".mp3") ? "audio/mpeg" : "audio/wav";
    return { buffer, contentType };
  } catch {
    return null;
  }
}

export type FrejunCallResponse = {
  status: number;
  data: unknown;
};

/** Initiates an outbound IVR call via FreJun Teler. */
export async function initiateFrejunCall(input: {
  phone: string;
  promptText?: string;
  commentText?: string;
  locale?: IvrLocale;
  mode?: "vote" | "units";
  orderId?: string;
  recordType?: string;
  recordId?: string;
  shgId?: string;
  leaderId?: string;
}): Promise<FrejunCallResponse> {
  const c = config();
  if (!c.apiKey || !c.fromNumber || !c.publicBaseUrl) {
    throw new Error("FREJUN_NOT_CONFIGURED");
  }

  const promptText = (input.promptText ?? "").trim() || DEFAULT_PROMPT;
  const commentText = (input.commentText ?? "").trim() || promptText;
  const locale: IvrLocale =
    input.locale === "hi" || input.locale === "kn" ? input.locale : "en";
  const inferredMode: "vote" | "units" =
    input.mode === "units" || /units?\s+(?:you\s+)?completed|enter\s+the\s+number\s+of\s+units/i.test(promptText)
      ? "units"
      : "vote";

  const normalizedPhone = toE164(input.phone);
  const ctx: IvrCallContext = {
    commentText,
    promptText,
    locale,
    mode: inferredMode,
    callerPhone: normalizedPhone,
    orderId: input.orderId ?? (input.recordType === "order" ? input.recordId : undefined),
    recordType: input.recordType,
    recordId: input.recordId,
    shgId: input.shgId,
    leaderId: input.leaderId,
  };
  await saveLatestCallContext(ctx);

  const payload = JSON.stringify({
    from_number: c.fromNumber,
    to_number: normalizedPhone,
    flow_url: `${c.publicBaseUrl}/api/ivr/flow`,
    status_callback_url: `${c.publicBaseUrl}/api/ivr/webhook`,
    record: false,
  });

  let res: Response | null = null;
  let rawText = "";
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      res = await fetch(FREJUN_INITIATE_URL, {
        method: "POST",
        headers: {
          "x-api-key": c.apiKey,
          "Content-Type": "application/json",
        },
        body: payload,
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
      rawText = await res.text();
      if (res.ok || (res.status !== 429 && res.status < 500)) break;
    } catch (err) {
      lastErr = err;
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  if (!res) {
    const msg = lastErr instanceof Error ? lastErr.message : "FreJun network timeout";
    upsertIvrStatus({
      id: `failed-${Date.now()}`,
      phone: normalizedPhone,
      locale,
      orderId: ctx.orderId,
      stage: "Failed",
      reason: msg,
    });
    throw new Error(`frejun call failed: ${msg}`);
  }
  let data: unknown = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = rawText;
    }
  }

  if (!res.ok) {
    const detail = rawText.slice(0, 300);
    upsertIvrStatus({
      id: `failed-${Date.now()}`,
      phone: normalizedPhone,
      locale,
      orderId: ctx.orderId,
      stage: "Failed",
      reason: `HTTP ${res.status}${detail ? `: ${detail}` : ""}`,
    });
    throw new Error(`frejun call failed: ${res.status}${detail ? ` ${detail}` : ""}`);
  }

  const callId = (data as { data?: { id?: string } } | null)?.data?.id;
  upsertIvrStatus({
    id: callId ?? `queued-${Date.now()}`,
    phone: normalizedPhone,
    locale,
    orderId: ctx.orderId,
    stage: "Queued",
  });
  if (callId) {
    await saveLatestCallContext(ctx, callId);
  }

  return { status: res.status, data };
}
