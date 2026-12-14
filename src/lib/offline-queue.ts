/**
 * Offline queue for member work updates.
 *
 * A member on a patchy connection can confirm units with no signal; the update
 * is kept in localStorage and posted when the network returns. Replays are safe
 * because the server keys every update on the client id.
 *
 * Entries carry the user who made them. These phones are often shared, so a
 * queue left behind by another member must never be sent under the next
 * person's session.
 */
export const QUEUE_KEY = "sakhisetu.queue.v1";
export const QUEUE_EVENT = "sakhisetu:queued";

export type QueuedUpdate = {
  ownerId: string;
  orderId: string;
  units: number;
  clientId: string;
  queuedAt: string;
};

function isQueued(value: unknown): value is QueuedUpdate {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.ownerId === "string" &&
    typeof item.orderId === "string" &&
    typeof item.clientId === "string" &&
    typeof item.units === "number" &&
    Number.isInteger(item.units) &&
    item.units > 0
  );
}

export function readQueue(): QueuedUpdate[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(QUEUE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter(isQueued) : [];
  } catch {
    return [];
  }
}

function writeQueue(items: QueuedUpdate[]): void {
  window.localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
  window.dispatchEvent(new Event(QUEUE_EVENT));
}

export function enqueueUpdate(item: Omit<QueuedUpdate, "queuedAt">): void {
  const queue = readQueue().filter((queued) => queued.clientId !== item.clientId);
  queue.push({ ...item, queuedAt: new Date().toISOString() });
  writeQueue(queue);
}

export function queueLengthFor(ownerId: string): number {
  return readQueue().filter((queued) => queued.ownerId === ownerId).length;
}

/**
 * Sends this member's queued updates in order. Keeps an item when the session
 * expired or the server is unreachable, and drops it when the server permanently
 * rejects it (for example the allocation changed), so one bad row cannot block
 * the queue.
 */
export async function flushQueue(ownerId: string): Promise<number> {
  if (typeof window === "undefined" || !navigator.onLine) return 0;

  let sent = 0;
  for (const item of readQueue().filter((queued) => queued.ownerId === ownerId)) {
    try {
      const response = await fetch("/api/member/task-update", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: item.orderId, units: item.units, clientId: item.clientId }),
      });
      if (response.ok) {
        sent += 1;
        writeQueue(readQueue().filter((queued) => queued.clientId !== item.clientId));
        continue;
      }
      if (response.status === 401 || response.status === 429 || response.status >= 500) return sent;
      writeQueue(readQueue().filter((queued) => queued.clientId !== item.clientId));
    } catch {
      return sent;
    }
  }
  return sent;
}
