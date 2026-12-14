export type IvrCallStage =
  | "Queued"
  | "Ringing"
  | "Answered"
  | "Message played"
  | "Key pressed"
  | "Failed";

export type IvrRecipientStatus = {
  id: string;
  phone: string;
  locale: "en" | "hi" | "kn";
  orderId?: string;
  stage: IvrCallStage;
  digit?: string;
  reason?: string;
  updatedAt: string;
};

const MAX_RECORDS = 40;
const globalForIvr = globalThis as typeof globalThis & {
  __ivrStatusRecords?: Map<string, IvrRecipientStatus>;
};
const records = (globalForIvr.__ivrStatusRecords ??= new Map<string, IvrRecipientStatus>());

export function upsertIvrStatus(entry: {
  id: string;
  phone: string;
  locale?: "en" | "hi" | "kn";
  orderId?: string;
  stage: IvrCallStage;
  digit?: string;
  reason?: string;
}): IvrRecipientStatus {
  const prev = records.get(entry.id);
  const next: IvrRecipientStatus = {
    id: entry.id,
    phone: entry.phone || prev?.phone || "unknown",
    locale: entry.locale ?? prev?.locale ?? "en",
    orderId: entry.orderId ?? prev?.orderId,
    stage: entry.stage,
    digit: entry.digit ?? prev?.digit,
    reason: entry.reason ?? prev?.reason,
    updatedAt: new Date().toISOString(),
  };
  records.set(entry.id, next);
  if (records.size > MAX_RECORDS) {
    const oldest = records.keys().next().value;
    if (oldest) records.delete(oldest);
  }
  return next;
}

export function mapGatewayEventToStage(event: string, digit?: string | null): IvrCallStage {
  if (digit) return "Key pressed";
  const ev = event.toLowerCase();
  if (/fail|busy|no-answer|reject|error|cancel/.test(ev)) return "Failed";
  if (/ring/.test(ev)) return "Ringing";
  if (/answer|in-progress|start|connect/.test(ev)) return "Answered";
  if (/play|stream|complete/.test(ev)) return "Message played";
  return "Queued";
}

export function listIvrStatuses(): IvrRecipientStatus[] {
  return Array.from(records.values()).sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
}
