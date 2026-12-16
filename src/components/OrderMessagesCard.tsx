"use client";

import { useState } from "react";
import { AudioButton } from "@/components/AudioButton";
import { Badge, Card, inputClass } from "@/components/ui";
import { useSpeechInput } from "@/hooks/useSpeechInput";
import type { OrderMessageView } from "@/lib/services/order-messages";

export function OrderMessagesCard({
  orderId,
  role,
  peerLabel,
  locale = "en",
  initialMessages,
}: {
  orderId: string;
  role: "BUYER" | "LEADER";
  peerLabel: string;
  locale?: string;
  initialMessages: OrderMessageView[];
}) {
  const [messages, setMessages] = useState<OrderMessageView[]>(initialMessages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const speech = useSpeechInput({
    lang: locale === "hi" ? "hi-IN" : locale === "kn" ? "kn-IN" : "en-IN",
    onTranscript: (text) => setDraft((prev) => (prev ? `${prev} ${text}` : text)),
  });

  async function refresh() {
    setRefreshing(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/messages`);
      const json = (await res.json()) as { ok?: boolean; messages?: OrderMessageView[]; error?: string };
      if (res.ok && json.ok && json.messages) {
        setMessages(json.messages);
      } else {
        setError(json.error ?? "Could not load messages");
      }
    } catch {
      setError("Network error while refreshing messages");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = draft.trim();
    if (!clean || sending) return;
    if (speech.listening) speech.toggle();
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: clean }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: OrderMessageView; error?: string };
      if (!res.ok || !json.ok || !json.message) {
        setError(json.error ?? "Could not send message");
        return;
      }
      setMessages((prev) => [...prev, json.message!]);
      setDraft("");
    } catch {
      setError("Network error while sending message");
    } finally {
      setSending(false);
    }
  }

  const title = role === "BUYER" ? `Messages with SHG Leader (${peerLabel})` : `Messages with Buyer (${peerLabel})`;

  return (
    <Card
      title={title}
      subtitle="Direct order communication between Buyer and SHG Leader"
    >
      <div data-sakhi-id="order-messages-panel" className="space-y-3">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={refreshing}
            className="rounded-[8px] border border-line bg-white px-3 py-1 text-xs font-semibold text-teal hover:bg-[#eef5f3] disabled:opacity-60"
          >
            {refreshing ? "Refreshing..." : "↻ Refresh"}
          </button>
        </div>

        {messages.length === 0 ? (
          <p className="rounded-[8px] border border-dashed border-line bg-surface-low p-3 text-sm text-muted">
            No messages on this order yet. Send a message below to {role === "BUYER" ? "the SHG Leader" : "the Buyer"}.
          </p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto rounded-[10px] border border-line bg-surface-low p-3">
            {messages.map((msg) => {
              const mine = msg.senderRole === role;
              return (
                <li
                  key={msg.id}
                  className={`rounded-[10px] border p-3 ${
                    mine ? "ml-6 border-teal/40 bg-[#eef5f3]" : "mr-6 border-line bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge tone={msg.senderRole === "LEADER" ? "gold" : "info"}>
                        {msg.senderRole === "LEADER" ? "SHG Leader" : "Buyer"}
                      </Badge>
                      <span className="text-xs font-bold text-ink">{msg.senderName}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-muted">
                        {new Date(msg.createdAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone: "Asia/Kolkata",
                        })}
                      </span>
                      <AudioButton text={msg.body} locale={locale} label="Listen" />
                    </div>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink">{msg.body}</p>
                </li>
              );
            })}
          </ul>
        )}

        <form onSubmit={handleSend} className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              required
              placeholder={
                role === "BUYER"
                  ? "Write a message to the SHG Leader..."
                  : "Write a message to the Buyer..."
              }
              aria-label="Order message"
              className={`${inputClass} min-w-[220px] flex-1`}
            />
            <button
              type="button"
              onClick={speech.toggle}
              className={`min-h-[44px] rounded-[8px] border px-3 text-xs font-bold ${
                speech.listening
                  ? "border-danger bg-danger text-white"
                  : "border-teal bg-white text-teal hover:bg-[#eef5f3]"
              }`}
            >
              {speech.listening ? "⏹ Stop Mic" : "🎙 Speak"}
            </button>
            <button
              type="submit"
              data-sakhi-id="order-message-send"
              disabled={sending || draft.trim().length === 0}
              className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark disabled:opacity-60"
            >
              {sending ? "Sending..." : "Send Message"}
            </button>
          </div>
          {speech.error ? <p className="text-xs font-medium text-amber-800">{speech.error}</p> : null}
          {error ? (
            <p role="alert" className="text-xs font-semibold text-danger">
              {error}
            </p>
          ) : null}
        </form>
      </div>
    </Card>
  );
}
