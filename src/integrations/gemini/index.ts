import type { CompanionAdapter } from "@/integrations/companion";
import { systemPrompt, userPrompt } from "@/lib/agent/prompt";

/**
 * Gemini companion (feature-flagged). Read-only: it may look at the facts handed
 * to it by the caller, never call a write action, never see a PIN, and never
 * invent an amount (amounts come from the database).
 */
const apiKey = () => process.env.GEMINI_API_KEY ?? "";

const enabled = () => process.env.NEXT_PUBLIC_COMPANION_LLM === "on" && Boolean(apiKey());

/** Model names change; GEMINI_MODEL overrides without a code edit. */
const modelName = () => process.env.GEMINI_MODEL ?? "gemini-3.8-flash";
/** Generation can be slow; the UI falls back to the rule-based answer. */
const TIMEOUT_MS = 25_000;

export function geminiCompanion(): CompanionAdapter {
  if (!enabled()) {
    return {
      provider: "mock",
      model: modelName(),
      available: false,
      async ask() {
        return { answer: "" };
      },
    };
  }

  return {
    provider: "gemini",
    model: modelName(),
    available: true,
    async ask({ question, locale, facts, history, role }) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName()}:generateContent`,
          {
            method: "POST",
            headers: { "x-goog-api-key": apiKey(), "Content-Type": "application/json" },
            signal: AbortSignal.timeout(TIMEOUT_MS),
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt(locale, role) }] },
              contents: [
                ...(history ?? []).slice(-6).map((turn) => ({
                  role: turn.role === "assistant" ? "model" : "user",
                  parts: [{ text: turn.content }],
                })),
                { role: "user", parts: [{ text: userPrompt({ facts, question, history: [], role }) }] },
              ],
              generationConfig: {
                temperature: 0.4,
                maxOutputTokens: 700,
                thinkingConfig: { thinkingBudget: 0 },
              },
            }),
          },
        );
        if (!res.ok) return { answer: "" };
        const json = (await res.json()) as {
          candidates?: { content?: { parts?: { text?: string }[] } }[];
        };
        return { answer: json.candidates?.[0]?.content?.parts?.[0]?.text ?? "" };
      } catch {
        // Timeout or network failure: the caller falls back to the plan.
        return { answer: "" };
      }
    },
  };
}
