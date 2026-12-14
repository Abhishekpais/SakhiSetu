import { z } from "zod";
import { companionModel } from "@/integrations/companion";
import { parseJsonBody, requireApiUser } from "@/lib/api-auth";
import { db } from "@/lib/db";
import { fixBasicGrammar } from "@/lib/grammar";
import { computeSmsSegments } from "@/lib/sms-segments";

const DraftSchema = z.object({
  orderId: z.string().trim().optional(),
  locale: z.enum(["auto", "en", "hi", "kn", "ta", "te", "mr", "bn", "gu", "ml", "pa", "or", "as"]).optional(),
  spokenText: z.string().trim().max(500).optional(),
  mode: z.enum(["draft", "proofread"]).optional(),
});

function politeFallbackSms(spoken: string, locale: string): string {
  const clean = fixBasicGrammar(spoken);
  if (locale === "hi") {
    return `नमस्ते सखी सदस्यों, कृपया ध्यान दें: ${clean} धन्यवाद - सखीसेतु।`;
  }
  if (locale === "kn") {
    return `ನಮಸ್ಕಾರ ಸಖಿ ಸದಸ್ಯರೇ, ದಯವಿಟ್ಟು ಗಮನಿಸಿ: ${clean} ಧನ್ಯವಾದಗಳು - ಸಖಿಸೇತು.`;
  }
  if (locale === "auto") {
    return clean;
  }
  return `Dear Sakhi members, ${clean} Thank you - SakhiSetu.`;
}

/**
 * POST /api/leader/draft-message
 * Supports:
 * 1) `mode: "proofread"` — detects ANY language and corrects all grammatical, spelling,
 *    tense, and punctuation errors in that same language.
 * 2) `mode: "draft"` (default) — corrects grammar and turns spoken/typed intent into a
 *    polite, concise SMS/IVR prompt in the selected language (`auto`, `en`, `hi`, `kn`).
 */
export async function POST(request: Request): Promise<Response> {
  const auth = await requireApiUser(["LEADER", "OPS"]);
  if (auth.error) return auth.error;

  const parsedBody = await parseJsonBody(request);
  const raw = parsedBody.error ? {} : parsedBody.data;
  const parsed = DraftSchema.safeParse(raw);
  const locale = parsed.success ? (parsed.data.locale ?? "en") : "en";
  const orderId = parsed.success ? parsed.data.orderId : undefined;
  const spokenText = parsed.success ? (parsed.data.spokenText ?? "").trim() : "";
  const mode = parsed.success ? (parsed.data.mode ?? "draft") : "draft";

  if (spokenText) {
    let message = "";
    const model = companionModel();
    if (model.available) {
      const langMap: Record<string, string> = {
        hi: "Hindi (Devanagari)",
        kn: "Kannada",
        en: "English",
        ta: "Tamil",
        te: "Telugu",
        mr: "Marathi",
        bn: "Bengali",
        gu: "Gujarati",
        ml: "Malayalam",
        pa: "Punjabi",
        or: "Odia",
        as: "Assamese",
      };
      const targetLangName =
        locale === "auto" ? "the exact same language as the input" : (langMap[locale] ?? "English");

      const question =
        mode === "proofread" || locale === "auto"
          ? `Fix all grammatical, spelling, verb-tense, and punctuation errors in the following text while keeping it in its original language (any language: English, Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Hinglish, etc.) and preserving names, numbers, dates, and times. IMPORTANT: Output ONLY the corrected text itself — do NOT include any preamble like "The language is..." or "The corrected sentence is...", no quotes, and no markdown:\n\n${spokenText}`
          : `Fix any grammatical or spelling errors and rewrite this spoken SHG leader note into one short, polite, grammatically correct SMS in ${targetLangName} (under 140 characters if possible). Output ONLY the SMS text itself with no preamble, no markdown, and no quotes:\n\n${spokenText}`;

      try {
        const res = await model.ask({
          question,
          locale: locale === "auto" ? "en" : locale,
          facts: `Task: ${mode === "proofread" ? "Grammar & spelling correction in any language" : `Polite grammatically correct SMS in ${targetLangName}`}. Output ONLY the final text, with zero explanation or preamble.`,
          history: [],
          role: "LEADER",
        });
        const candidate = res.answer
          .trim()
          .replace(/^(?:the language is [^.\n]+[.:]\s*)+/i, "")
          .replace(/^(?:here is |the )?(?:corrected|fixed|rewritten)\s+(?:sentence|text|message|sms)\s*(?:is|:)\s*/i, "")
          .replace(/^["']|["']$/g, "")
          .trim();
        if (candidate && candidate.length <= 400) {
          message = mode === "proofread" ? fixBasicGrammar(candidate) : candidate;
        }
      } catch {
        // Fall back to deterministic grammar cleanup below.
      }
    }

    if (!message) {
      message = mode === "proofread" ? fixBasicGrammar(spokenText) : politeFallbackSms(spokenText, locale);
    }

    return Response.json({
      ok: true,
      message,
      corrected: true,
      ...computeSmsSegments(message),
    });
  }

  const order = orderId
    ? await db.order.findUnique({
        where: { id: orderId },
        select: { code: true, title: true, units: true, unitLabel: true, dueAt: true },
      })
    : null;

  const code = order?.code ?? "ORD-1002";
  const title = order?.title ?? "active SHG order";
  const unitsText = order ? `${order.units} ${order.unitLabel}` : "assigned units";

  const templates: Record<"en" | "hi" | "kn", string> = {
    en: `Reminder for ${code} (${title}, ${unitsText}): please confirm your progress today. Press 1 to confirm, press 2 to decline.`,
    hi: `${code} (${title}, ${unitsText}) के लिए अनुस्मारक: कृपया आज अपनी प्रगति दर्ज करें। पुष्टि के लिए 1 दबाएं, अस्वीकार करने के लिए 2 दबाएं।`,
    kn: `${code} (${title}, ${unitsText}) ಜ್ಞಾಪನೆ: ದಯವಿಟ್ಟು ಇಂದು ನಿಮ್ಮ ಪ್ರಗತಿಯನ್ನು ದೃಢೀಕರಿಸಿ. ದೃಢೀಕರಿಸಲು 1 ಒತ್ತಿರಿ, ನಿರಾಕರಿಸಲು 2 ಒತ್ತಿರಿ.`,
  };

  const templateLocale: "en" | "hi" | "kn" = locale === "hi" || locale === "kn" ? locale : "en";
  const message = templates[templateLocale];
  return Response.json({
    ok: true,
    message,
    corrected: false,
    ...computeSmsSegments(message),
  });
}
