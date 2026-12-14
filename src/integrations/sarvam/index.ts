import { mockSpeech } from "./mock";

/**
 * Sarvam AI speech adapter: text-to-speech for audio buttons and the companion,
 * speech-to-text for spoken minutes. Key empty -> mock (no audio, the browser
 * falls back to the device's own speech synthesis).
 */
export type SpeechAdapter = {
  readonly mode: "mock" | "sandbox";
  synthesize(input: { text: string; locale: string }): Promise<{ audioBase64: string; mimeType: string } | null>;
  transcribe(input: { audioBase64: string; locale: string }): Promise<{ text: string }>;
};

const key = () => process.env.SARVAM_API_KEY ?? "";
export const hasSarvam = () => key().length > 0;

const LANG: Record<string, string> = {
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
  or: "od-IN",
  as: "as-IN",
};

function pcmToWavBase64(pcmBase64: string, sampleRate = 24000): string {
  const pcm = Buffer.from(pcmBase64, "base64");
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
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
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString("base64");
}

export function speech(): SpeechAdapter {
  const apiKey = key();
  if (!apiKey) return mockSpeech;

  return {
    mode: "sandbox",
    async synthesize({ text, locale }) {
      try {
        const res = await fetch("https://api.sarvam.ai/text-to-speech", {
          method: "POST",
          headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            text: text.slice(0, 500),
            target_language_code: LANG[locale] ?? "en-IN",
            // bulbul:v2 was retired by Sarvam; v3 speakers differ, so both are configurable.
            model: process.env.SARVAM_TTS_MODEL ?? "bulbul:v3",
            speaker: process.env.SARVAM_TTS_SPEAKER ?? "priya",
            speech_sample_rate: 22050,
          }),
        });
        if (res.ok) {
          const json = (await res.json()) as { audios?: string[] };
          const audio = json.audios?.[0];
          if (audio) {
            // v3 returns WAV (RIFF header) but a different model may return MP3.
            return { audioBase64: audio, mimeType: audio.startsWith("UklGR") ? "audio/wav" : "audio/mpeg" };
          }
        }
      } catch {
        // Fall through to Gemini TTS
      }

      const geminiKey = (process.env.GEMINI_API_KEY ?? "").trim();
      if (geminiKey) {
        try {
          const gRes = await fetch(
            "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent",
            {
              method: "POST",
              headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [{ parts: [{ text: text.slice(0, 500) }] }],
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
                },
              }),
            },
          );
          if (gRes.ok) {
            const gJson = (await gRes.json()) as {
              candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
            };
            const inline = gJson.candidates?.[0]?.content?.parts?.[0]?.inlineData;
            if (inline?.data) {
              const rateMatch = inline.mimeType?.match(/rate=(\d+)/i);
              const rate = rateMatch?.[1] ? Number(rateMatch[1]) : 24000;
              return { audioBase64: pcmToWavBase64(inline.data, rate), mimeType: "audio/wav" };
            }
          }
        } catch {
          // Fall through to null
        }
      }
      return null;
    },
    async transcribe({ audioBase64, locale }) {
      const form = new FormData();
      form.append("file", new Blob([Buffer.from(audioBase64, "base64")], { type: "audio/wav" }), "speech.wav");
      form.append("model", "saaras:v3");
      form.append("language_code", LANG[locale] ?? "en-IN");
      try {
        const res = await fetch("https://api.sarvam.ai/speech-to-text", {
          method: "POST",
          headers: { "api-subscription-key": apiKey },
          body: form,
        });
        if (res.ok) {
          const json = (await res.json()) as { transcript?: string };
          return { text: json.transcript ?? "" };
        }
        const detail = await res.text().catch(() => "");
        console.warn(`[SARVAM STT] failed ${res.status}: ${detail}`);
      } catch (err) {
        console.warn("[SARVAM STT] error:", err);
      }

      // Fallback to Gemini audio transcription when Sarvam STT is out of credits or unavailable
      const geminiKey = (process.env.GEMINI_API_KEY ?? "").trim();
      if (geminiKey) {
        const gModel = (process.env.GEMINI_STT_MODEL ?? "gemini-3.5-flash-lite").trim();
        const gRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${gModel}:generateContent`,
          {
            method: "POST",
            headers: { "x-goog-api-key": geminiKey, "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    {
                      text: `Transcribe the spoken words or numbers from this short phone call audio (expected language: ${locale}). Output ONLY the transcript text, nothing else.`,
                    },
                    { inlineData: { mimeType: "audio/wav", data: audioBase64 } },
                  ],
                },
              ],
            }),
          },
        );
        if (gRes.ok) {
          const gJson = (await gRes.json()) as {
            candidates?: { content?: { parts?: { text?: string }[] } }[];
          };
          const text = gJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
          return { text };
        }
        const gErr = await gRes.text().catch(() => "");
        throw new Error(`gemini stt fallback failed: ${gRes.status} ${gErr}`);
      }

      throw new Error("sarvam stt failed and GEMINI_API_KEY fallback unavailable");
    },
  };
}

