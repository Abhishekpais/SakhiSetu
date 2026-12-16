import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { db } from "@/lib/db";
import { saveIvrVote } from "@/lib/services/ivr-votes";
import { recordTaskUpdate } from "@/lib/services/orders";
import type { AuthUser } from "@/lib/session";
import { upsertIvrStatus } from "@/lib/ivr/status";
import { detectDtmfInPcm16 } from "./dtmf";
import {
  generatePcm16Audio,
  getCallContextByCallId,
  pcm16ToWav,
  type IvrCallContext,
  type IvrLocale,
} from "./index";
import { speech } from "@/integrations/sarvam";

type StreamMessage = {
  type?: string;
  call_id?: string;
  stream_id?: string;
  digit?: string | number;
  dtmf?: string | number;
  data?: {
    sample_rate?: number;
    audio_b64?: string;
    digit?: string | number;
    dtmf?: string | number;
  };
};

export type DtmfOutcome = "CONFIRMED" | "DECLINED" | "NO_RESPONSE" | "ERROR";

const INPUT_TIMEOUT_MS = 12_000;
const MAX_RETRIES = 2;

const PHRASES: Record<
  IvrLocale,
  {
    confirmed: string;
    declined: string;
    invalidInput: string;
    goodbye: string;
    error: string;
  }
> = {
  en: {
    confirmed: "Thank you, your response has been recorded.",
    declined: "Thank you, your response has been recorded.",
    invalidInput: "We did not receive a valid input.",
    goodbye: "We did not receive a valid input. Goodbye.",
    error: "Sorry, something went wrong.",
  },
  hi: {
    confirmed: "धन्यवाद, आपकी प्रतिक्रिया दर्ज कर ली गई है।",
    declined: "धन्यवाद, आपकी प्रतिक्रिया दर्ज कर ली गई है।",
    invalidInput: "हमें कोई मान्य इनपुट प्राप्त नहीं हुआ।",
    goodbye: "हमें कोई मान्य इनपुट प्राप्त नहीं हुआ। नमस्ते।",
    error: "क्षमा करें, कुछ गलत हो गया।",
  },
  kn: {
    confirmed: "ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ದಾಖಲಿಸಲಾಗಿದೆ.",
    declined: "ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ದಾಖಲಿಸಲಾಗಿದೆ.",
    invalidInput: "ನಮಗೆ ಮಾನ್ಯವಾದ ಇನ್‌ಪುಟ್ ಬಂದಿಲ್ಲ.",
    goodbye: "ನಮಗೆ ಮಾನ್ಯವಾದ ಇನ್‌ಪುಟ್ ಬಂದಿಲ್ಲ. ಧನ್ಯವಾದಗಳು.",
    error: "ಕ್ಷಮಿಸಿ, ಏನೋ ತಪ್ಪಾಗಿದೆ.",
  },
};

function sendPcmChunks(
  ws: WebSocket,
  pcm: Buffer,
  sampleRate: number,
  shouldStop: () => boolean,
): Promise<void> {
  return new Promise((resolve) => {
    const chunkBytes = Math.floor(sampleRate * 0.2) * 2; // 200ms of 16-bit mono
    let offset = 0;
    let chunkId = 0;

    function sendNext() {
      if (shouldStop() || ws.readyState !== WebSocket.OPEN || offset >= pcm.length) {
        resolve();
        return;
      }
      const slice = pcm.subarray(offset, offset + chunkBytes);
      offset += chunkBytes;
      chunkId += 1;
      ws.send(
        JSON.stringify({
          type: "audio",
          audio_b64: slice.toString("base64"),
          chunk_id: String(chunkId),
        }),
      );
      setTimeout(sendNext, 180);
    }

    sendNext();
  });
}

async function writeAuditLog(input: {
  callId: string | null;
  digit: string | null;
  outcome: DtmfOutcome;
  ctx: IvrCallContext;
}): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        actorRole: "LEADER",
        action: input.digit ? "IVR_DTMF_PRESSED" : "IVR_DTMF_TIMEOUT",
        target: input.ctx.orderId ? "order" : input.ctx.recordType ?? "ivr_call",
        targetId: input.ctx.orderId ?? input.ctx.recordId ?? input.callId,
        meta: JSON.stringify({
          callId: input.callId,
          callerPhone: input.ctx.callerPhone ?? null,
          digit: input.digit,
          outcome: input.outcome,
          shgId: input.ctx.shgId ?? null,
        }),
      },
    });
  } catch (error) {
    console.warn("[IVR WS] auditLog skipped:", error instanceof Error ? error.message : error);
  }
}

/** Attaches the `/ws/ivr` WebSocket server for FreJun Teler `stream` sessions. */
export function attachIvrWebSocketServer(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const urlPath = (req.url ?? "").split("?")[0];
    if (urlPath !== "/ws/ivr") return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws: WebSocket) => {
    let streamId = "";
    let callId: string | null = null;
    let sampleRate = 8000;
    let retriesUsed = 0;
    let closed = false;
    let processing = false;
    let interruptPlayback = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    let activeCtx: IvrCallContext | null = null;
    let incomingPcm: Buffer = Buffer.alloc(0);
    let lastToneDigit: string | null = null;
    let lastToneHits = 0;
    let listeningForVoice = false;
    let voiceStarted = false;
    let silenceChunks = 0;
    let voiceChunks: Buffer[] = [];
    let voiceBytes = 0;
    let unitDigitBuffer = "";
    let unitDigitTimer: ReturnType<typeof setTimeout> | null = null;

    function parseVoiceVote(transcript: string): "1" | "2" | null {
      const clean = transcript.trim().toLowerCase();
      if (!clean) return null;
      if (/\b(yes|yeah|yep|ok|okay|confirm|accept|agree|one|1|haan|ha|ji|haudu|houdu)\b|हाँ|हां|एक|ಹೌದು|ಒಂದು/i.test(clean)) {
        return "1";
      }
      if (/\b(no|nope|nah|reject|decline|cancel|two|2|nahi|na|illa)\b|नहीं|ना|दो|ಇಲ್ಲ|ಎರಡು/i.test(clean)) {
        return "2";
      }
      return null;
    }

    function parseVoiceUnits(transcript: string): number | null {
      const numMatch = transcript.match(/\b(\d{1,3})\b/);
      if (numMatch?.[1]) {
        const n = Number(numMatch[1]);
        if (Number.isInteger(n) && n > 0) return n;
      }
      const words: Record<string, number> = {
        one: 1, two: 2, three: 3, four: 4, five: 5,
        six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
        ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5,
        ondu: 1, eradu: 2, mooru: 3, nalku: 4, aidu: 5, hattu: 10,
      };
      const lower = transcript.toLowerCase();
      for (const [w, n] of Object.entries(words)) {
        if (new RegExp(`\\b${w}\\b`, "i").test(lower)) return n;
      }
      return null;
    }

    async function saveUnitsFromIvr(units: number, ctx: IvrCallContext): Promise<string> {
      const phone10 = (ctx.callerPhone ?? "").replace(/\D/g, "").slice(-10);
      if (!phone10) return PHRASES[ctx.locale].error;
      const members = await db.member.findMany({
        where: { active: true },
        include: { user: { select: { id: true, role: true, loginId: true } } },
      });
      const member = members.find((m) => m.phone.replace(/\D/g, "").slice(-10) === phone10);
      if (!member) return PHRASES[ctx.locale].error;
      const allocation = await db.allocation.findFirst({
        where: {
          memberId: member.id,
          ...(ctx.orderId ? { orderId: ctx.orderId } : { order: { status: "IN_PRODUCTION" } }),
        },
        include: { order: { select: { id: true, code: true, unitLabel: true } } },
        orderBy: { createdAt: "desc" },
      });
      if (!allocation) return PHRASES[ctx.locale].error;
      const actor: AuthUser = {
        id: member.user.id,
        role: member.user.role as AuthUser["role"],
        loginId: member.user.loginId,
        displayName: member.name,
        shgId: member.shgId,
        memberId: member.id,
        buyerId: undefined,
        mustChangePin: false,
      };
      await recordTaskUpdate(
        {
          memberId: member.id,
          orderId: allocation.orderId,
          units,
          clientId: `ivr-ws-units-${callId ?? Date.now()}-${member.id}-${units}`,
          note: "Collected via IVR call",
        },
        actor,
      );
      return `Thank you ${member.name}. Recorded ${units} ${allocation.order.unitLabel} for order ${allocation.order.code}.`;
    }

    const clearTimer = () => {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
    };

    const buildFullPrompt = (ctx: IvrCallContext) =>
      ctx.commentText && ctx.commentText !== ctx.promptText
        ? `${ctx.commentText}. ${ctx.promptText}`
        : ctx.promptText;

    const playAndArmTimeout = async (text: string, locale: IvrLocale) => {
      interruptPlayback = false;
      listeningForVoice = false;
      voiceStarted = false;
      silenceChunks = 0;
      voiceChunks = [];
      voiceBytes = 0;
      const pcm = await generatePcm16Audio(text, locale, sampleRate, activeCtx?.mode ?? "vote");
      await sendPcmChunks(ws, pcm, sampleRate, () => closed || interruptPlayback);
      if (closed || interruptPlayback) return;

      if (!listeningForVoice) {
        listeningForVoice = true;
        console.log("[IVR WS VOICE ARMED]", { callId });
      }
      clearTimer();
      upsertIvrStatus({
        id: callId ?? `ws-${activeCtx?.callerPhone ?? "latest"}`,
        phone: activeCtx?.callerPhone ?? "unknown",
        locale,
        orderId: activeCtx?.orderId,
        stage: "Message played",
      });
      timeoutHandle = setTimeout(() => {
        if (voiceStarted && voiceChunks.length >= 5 && !processing && !closed) {
          void flushVoiceUtterance();
          return;
        }
        void handleInput(null);
      }, INPUT_TIMEOUT_MS);
    };

    const flushVoiceUtterance = async () => {
      if (processing || closed || voiceChunks.length === 0) return;
      const combined = Buffer.concat(voiceChunks);
      listeningForVoice = false;
      voiceStarted = false;
      silenceChunks = 0;
      voiceChunks = [];
      voiceBytes = 0;

      const ctx = activeCtx ?? (await getCallContextByCallId(callId));
      try {
        const wav = pcm16ToWav(combined, sampleRate);
        const stt = await speech().transcribe({
          audioBase64: wav.toString("base64"),
          locale: ctx.locale,
        });
        const transcript = stt.text.trim();
        console.log("[IVR WS VOICE TRANSCRIPT]", {
          callId,
          orderId: ctx.orderId,
          callerPhone: ctx.callerPhone,
          transcript,
        });

        await db.auditLog
          .create({
            data: {
              actorRole: "LEADER",
              action: "IVR_VOICE_RESPONSE",
              target: ctx.orderId ? "order" : "ivr_call",
              targetId: ctx.orderId ?? callId ?? "unknown",
              meta: JSON.stringify({
                callId,
                callerPhone: ctx.callerPhone ?? null,
                transcript,
              }),
            },
          })
          .catch(() => {});

        upsertIvrStatus({
          id: callId ?? `ws-${ctx.callerPhone ?? "latest"}`,
          phone: ctx.callerPhone ?? "unknown",
          locale: ctx.locale,
          orderId: ctx.orderId,
          stage: "Answered",
          reason: transcript ? `Voice: ${transcript}` : "Voice unclear",
        });

        if (ctx.mode === "units") {
          let spokenUnits = parseVoiceUnits(transcript);
          if (!spokenUnits && (process.env.GEMINI_API_KEY ?? "").trim()) {
            try {
              const gRes = await fetch(
                "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent",
                {
                  method: "POST",
                  headers: {
                    "x-goog-api-key": (process.env.GEMINI_API_KEY ?? "").trim(),
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    contents: [
                      {
                        parts: [
                          {
                            text: "The caller is speaking a number of units completed (e.g. 1, 2, 5, 10, 15, 20). Listen carefully and output ONLY the digits (e.g. 5). If they only said a greeting like hi/hello, output NONE.",
                          },
                          { inlineData: { mimeType: "audio/wav", data: wav.toString("base64") } },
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
                const gText = gJson.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
                console.log("[IVR WS GEMINI UNITS CHECK]", { callId, gText });
                if (!/none/i.test(gText)) {
                  spokenUnits = parseVoiceUnits(gText);
                }
              }
            } catch {
              // ignore fallback error
            }
          }
          if (spokenUnits) {
            await handleInput(String(spokenUnits));
            return;
          }
          // Don't burn a retry on a pickup greeting like "hi" / "hello"
          if (/^(?:hi|hello|hey|namaste|namaskara|haan|yes|ok)$/i.test(transcript.replace(/[.!?]/g, "").trim())) {
            await playAndArmTimeout("Please say the number of units you completed, for example 5 or 10.", ctx.locale);
            return;
          }
        }

        const voteDigit = parseVoiceVote(transcript);
        if (voteDigit) {
          await handleInput(voteDigit);
          return;
        }

        if (retriesUsed < MAX_RETRIES) {
          retriesUsed += 1;
          const retryText =
            ctx.mode === "units"
              ? transcript
                ? `I heard ${transcript}. Please say or press the number of units completed, like 5.`
                : "Please say or press the number of units completed."
              : transcript
                ? `I heard ${transcript}. Please say Yes to confirm, or say No to decline.`
                : PHRASES[ctx.locale].invalidInput;
          await playAndArmTimeout(retryText, ctx.locale);
          return;
        }
        await handleInput(null);
      } catch (err) {
        console.error("[IVR WS STT ERROR]", err);
        listeningForVoice = true;
      }
    };

    const speakAndClose = async (text: string, locale: IvrLocale) => {
      interruptPlayback = false;
      const pcm = await generatePcm16Audio(text, locale, sampleRate, activeCtx?.mode ?? "vote");
      await sendPcmChunks(ws, pcm, sampleRate, () => closed);
      if (ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    };

    const handleInput = async (digit: string | null) => {
      if (closed || processing) return;
      processing = true;
      interruptPlayback = true;
      clearTimer();

      const ctx = activeCtx ?? (await getCallContextByCallId(callId));
      const phrases = PHRASES[ctx.locale];

      if (ws.readyState === WebSocket.OPEN && streamId) {
        ws.send(JSON.stringify({ type: "clear", stream_id: streamId }));
      }

      if (ctx.mode === "units" && digit && /^[1-9]\d*$/.test(digit)) {
        const units = Number.parseInt(digit, 10);
        try {
          const msgText = await saveUnitsFromIvr(units, ctx);
          await writeAuditLog({ callId, digit, outcome: "CONFIRMED", ctx });
          upsertIvrStatus({
            id: callId ?? `ws-${ctx.callerPhone ?? "latest"}`,
            phone: ctx.callerPhone ?? "unknown",
            locale: ctx.locale,
            orderId: ctx.orderId,
            stage: "Key pressed",
            digit: String(units),
          });
          closed = true;
          await speakAndClose(msgText, ctx.locale);
        } catch (error) {
          console.error("[IVR WS ERROR] failed to save units:", error);
          closed = true;
          await speakAndClose(phrases.error, ctx.locale);
        }
        return;
      }

      if (digit === "1" || digit === "2") {
        const outcome: DtmfOutcome = digit === "1" ? "CONFIRMED" : "DECLINED";
        console.log("[IVR WS DIGIT]", { callId, digit, outcome, orderId: ctx.orderId, callerPhone: ctx.callerPhone });

        try {
          let resolvedOrderId = ctx.orderId;
          if (!resolvedOrderId && ctx.callerPhone) {
            const tail = ctx.callerPhone.replace(/\D/g, "").slice(-10);
            const members = await db.member.findMany({
              where: { active: true },
              select: { id: true, shgId: true, phone: true },
            });
            const member = members.find((m) => m.phone.replace(/\D/g, "").slice(-10) === tail);
            if (member) {
              const openOrder = await db.order.findFirst({
                where: {
                  shgId: member.shgId,
                  OR: [
                    { vote: { status: "OPEN" } },
                    { decisionVotes: { some: { status: "OPEN" } } },
                  ],
                },
                orderBy: { createdAt: "desc" },
                select: { id: true },
              });
              if (openOrder) resolvedOrderId = openOrder.id;
            }
          }
          if (resolvedOrderId && ctx.callerPhone) {
            const saved = await saveIvrVote({
              orderId: resolvedOrderId,
              callerPhone: ctx.callerPhone,
              callId: callId ?? "unknown",
              digit,
            });
            console.log("[IVR WS VOTE_SAVED]", saved);
          } else {
            console.warn("[IVR WS VOTE_SKIPPED] missing orderId or callerPhone", {
              callId,
              orderId: resolvedOrderId,
              callerPhone: ctx.callerPhone,
            });
          }
          await writeAuditLog({ callId, digit, outcome, ctx });
          upsertIvrStatus({
            id: callId ?? `ws-${ctx.callerPhone ?? "latest"}`,
            phone: ctx.callerPhone ?? "unknown",
            locale: ctx.locale,
            orderId: ctx.orderId,
            stage: "Key pressed",
            digit,
          });
          closed = true;
          await speakAndClose(digit === "1" ? phrases.confirmed : phrases.declined, ctx.locale);
        } catch (error) {
          console.error("[IVR WS ERROR] failed to save vote:", error);
          closed = true;
          await speakAndClose(phrases.error, ctx.locale);
        }
        return;
      }

      // Invalid digit or timeout
      if (retriesUsed < MAX_RETRIES) {
        retriesUsed += 1;
        console.log("[IVR WS RETRY]", { callId, digit, retriesUsed });
        processing = false;
        const retryPrompt = `${phrases.invalidInput} ${buildFullPrompt(ctx)}`;
        await playAndArmTimeout(retryPrompt, ctx.locale);
        return;
      }

      console.log("[IVR WS NO_RESPONSE]", { callId, digit, retriesUsed });
      await writeAuditLog({ callId, digit, outcome: "NO_RESPONSE", ctx });
      closed = true;
      await speakAndClose(phrases.goodbye, ctx.locale);
    };

    ws.on("message", async (raw) => {
      let msg: StreamMessage;
      try {
        msg = JSON.parse(raw.toString()) as StreamMessage;
      } catch {
        return;
      }

      if (msg.type !== "audio") {
        console.log("[IVR WS MSG]", { type: msg.type, callId, msg });
      }

      if (msg.type === "start") {
        streamId = msg.stream_id ?? "";
        callId = msg.call_id ?? null;
        sampleRate = msg.data?.sample_rate ?? 8000;
        incomingPcm = Buffer.alloc(0);
        activeCtx = await getCallContextByCallId(callId);
        console.log("[IVR WS START]", {
          callId,
          streamId,
          sampleRate,
          orderId: activeCtx.orderId ?? null,
          callerPhone: activeCtx.callerPhone ?? null,
        });

        await playAndArmTimeout(buildFullPrompt(activeCtx), activeCtx.locale);
        return;
      }

      if (closed || processing) return;

      if (msg.type === "dtmf") {
        const digit = String(msg.digit ?? msg.dtmf ?? msg.data?.digit ?? msg.data?.dtmf ?? "").trim();
        const curCtx = activeCtx ?? (await getCallContextByCallId(callId));
        if (curCtx.mode === "units") {
          if (digit === "#" || digit === "*") {
            if (unitDigitTimer) {
              clearTimeout(unitDigitTimer);
              unitDigitTimer = null;
            }
            const collected = unitDigitBuffer;
            unitDigitBuffer = "";
            await handleInput(collected || null);
            return;
          }
          if (/^\d+$/.test(digit)) {
            unitDigitBuffer += digit;
            interruptPlayback = true;
            clearTimer();
            if (unitDigitTimer) clearTimeout(unitDigitTimer);
            unitDigitTimer = setTimeout(() => {
              const collected = unitDigitBuffer;
              unitDigitBuffer = "";
              unitDigitTimer = null;
              void handleInput(collected || null);
            }, 1500);
            return;
          }
        }
        await handleInput(digit || null);
        return;
      }

      if (msg.type === "audio" && msg.data?.audio_b64) {
        const chunk = Buffer.from(msg.data.audio_b64, "base64");
        let peak = 0;
        for (let i = 0; i + 1 < chunk.length; i += 2) {
          const v = Math.abs(chunk.readInt16LE(i));
          if (v > peak) peak = v;
        }
        if (peak > 400) {
          console.log("[IVR WS AUDIO PEAK]", { callId, bytes: chunk.length, peak });
        }
        if (listeningForVoice && !processing && !closed) {
          if (peak >= 1500) {
            voiceStarted = true;
            silenceChunks = 0;
            voiceChunks.push(chunk);
            voiceBytes += chunk.length;
          } else if (voiceStarted) {
            silenceChunks += 1;
            voiceChunks.push(chunk);
            voiceBytes += chunk.length;
          }

          const maxVoiceBytes = Math.floor(sampleRate * 2.0) * 2; // 2.0s max utterance
          if (voiceStarted && (silenceChunks >= 12 || voiceBytes >= maxVoiceBytes)) {
            await flushVoiceUtterance();
            return;
          }
        }

        incomingPcm = Buffer.concat([incomingPcm, chunk]);
        const minBytes = Math.floor(sampleRate * 0.04) * 2; // 40ms PCM16
        if (incomingPcm.length >= minBytes) {
          const detected = detectDtmfInPcm16(incomingPcm, sampleRate);
          // Keep 20ms overlap so tones spanning packet boundaries are caught.
          const keepBytes = Math.floor(sampleRate * 0.02) * 2;
          incomingPcm = incomingPcm.subarray(Math.max(0, incomingPcm.length - keepBytes));
          if (detected) {
            if (detected === lastToneDigit) {
              lastToneHits += 1;
            } else {
              lastToneDigit = detected;
              lastToneHits = 1;
            }
            if (lastToneHits >= 2) {
              lastToneDigit = null;
              lastToneHits = 0;
              await handleInput(detected);
            }
          } else {
            lastToneDigit = null;
            lastToneHits = 0;
          }
        }
      }
    });

    ws.on("close", () => {
      closed = true;
      interruptPlayback = true;
      clearTimer();
    });
  });

  return wss;
}
