import type { CompanionAdapter } from "@/integrations/companion";
import { systemPrompt, userPrompt } from "@/lib/agent/prompt";

/**
 * Sarvam AI chat (Indic-first: 10 Indian languages + English, native script).
 * Read-only like the rest of the companion: it only sees the facts string and
 * never runs an action. Amounts come from the database, never from the model.
 */
const key = () => process.env.SARVAM_API_KEY ?? "";
export const hasSarvamChat = () => key().length > 0;

/**
 * "-conversations" is the instruct variant: it answers directly, while
 * sarvam-105b spends the token budget on reasoning_content and can return an
 * empty message. Both names are accepted by the API today.
 */
const model = () => process.env.SARVAM_CHAT_MODEL ?? "sarvam-105b-conversations";
const TIMEOUT_MS = 25_000;

export function sarvamChat(): CompanionAdapter {
  const apiKey = key();
  if (!apiKey) {
    return {
      provider: "mock",
      model: model(),
      available: false,
      async ask() {
        return { answer: "" };
      },
    };
  }

  return {
    provider: "sarvam",
    model: model(),
    available: true,
    async ask({ question, locale, facts, history, role }) {
      try {
        const res = await fetch("https://api.sarvam.ai/v1/chat/completions", {
          method: "POST",
          headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
          body: JSON.stringify({
            model: model(),
            temperature: 0.4,
            max_tokens: 700,
            messages: [
              { role: "system", content: systemPrompt(locale, role) },
              ...(history ?? []).slice(-6).map((turn) => ({ role: turn.role, content: turn.content })),
              { role: "user", content: userPrompt({ facts, question, history: [], role }) },
            ],
          }),
        });
        if (!res.ok) return { answer: "" };
        const json = (await res.json()) as {
          choices?: { message?: { content?: string | null } }[];
        };
        return { answer: json.choices?.[0]?.message?.content?.trim() ?? "" };
      } catch {
        // Timeout or network failure: the caller falls back to the plan.
        return { answer: "" };
      }
    },
  };
}
