import { phoneTail10 } from "@/lib/phone";

const TERMINAL_STAGE = /confirmed|rejected|failed|no answer|completed|message played|no response|key pressed/i;

/**
 * Waits until an outbound IVR call for `phone` finishes (or `maxWaitMs` elapses)
 * so one-by-one calling never overlaps active FreJun streams or overwrites call context.
 */
export async function waitForIvrCallCompletion(
  phone: string,
  startedAfterMs: number,
  maxWaitMs = 25_000,
): Promise<void> {
  const tail = phoneTail10(phone);
  if (!tail) return;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const res = await fetch("/api/ivr/status", { cache: "no-store" });
      if (!res.ok) continue;
      const json = (await res.json()) as {
        ok?: boolean;
        statuses?: { phone: string; stage: string; digit?: string; updatedAt: string }[];
      };
      if (!json.ok || !Array.isArray(json.statuses)) continue;
      const match = json.statuses.find((s) => phoneTail10(s.phone) === tail);
      if (match) {
        const updatedMs = new Date(match.updatedAt).getTime();
        if (updatedMs >= startedAfterMs - 2000 && (TERMINAL_STAGE.test(match.stage) || match.digit === "1" || match.digit === "2")) {
          return;
        }
      }
    } catch {
      // ignore transient poll failures while waiting
    }
  }
}
