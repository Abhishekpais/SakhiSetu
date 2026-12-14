import type { SpeechAdapter } from "./index";

/** Mock speech: no audio, no network. The UI falls back to on-device speech. */
export const mockSpeech: SpeechAdapter = {
  mode: "mock",
  async synthesize() {
    return null;
  },
  async transcribe({ audioBase64 }) {
    return { text: audioBase64 ? "Mock transcript of the group meeting." : "" };
  },
};
