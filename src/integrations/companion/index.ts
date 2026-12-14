import type { AgentRole, ChatTurn } from "@/lib/agent/prompt";
import { geminiCompanion } from "@/integrations/gemini";
import { sarvamChat } from "@/integrations/sarvam/chat";

/**
 * The companion's chat provider. Sarvam first (best Hindi/Kannada, same key as
 * the app's voice features), Gemini second, rules only as the last resort.
 * Every provider is read-only: it sees facts, never runs an action, never sees a
 * PIN, and never supplies an amount that is not already in the facts.
 */
export type CompanionInput = {
  question: string;
  locale: string;
  /** Everything the database knows about the group (and the order in focus). */
  facts: string;
  history?: ChatTurn[];
  /** Which portal asked. Defaults to the leader, the original companion. */
  role?: AgentRole;
};

export type CompanionAdapter = {
  readonly provider: "mock" | "sarvam" | "gemini";
  readonly model: string;
  readonly available: boolean;
  ask(input: CompanionInput): Promise<{ answer: string }>;
};

export function companionModel(): CompanionAdapter {
  const sarvam = sarvamChat();
  if (sarvam.available) return sarvam;
  const gemini = geminiCompanion();
  if (gemini.available) return gemini;
  return sarvam;
}
