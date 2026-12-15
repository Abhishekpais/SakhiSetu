"use client";

import { useEffect, useState } from "react";
import { Card, inputClass } from "@/components/ui";

export function MemberInviteCard({
  shgCode,
  shgName,
}: {
  shgCode: string;
  shgName: string;
}) {
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [phone, setPhone] = useState("");
  const [smsState, setSmsState] = useState<{ kind: "idle" | "sending" | "ok" | "err"; text?: string }>({
    kind: "idle",
  });

  const invitePath = `/register?role=MEMBER&shg=${encodeURIComponent(shgCode)}`;
  const [fullUrl, setFullUrl] = useState(invitePath);
  useEffect(() => {
    setFullUrl(`${window.location.origin}${invitePath}`);
  }, [invitePath]);

  async function copy(what: "code" | "link", value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard blocked in some non-HTTPS contexts
    }
  }

  async function sendInviteSms(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanPhone = phone.trim();
    if (!cleanPhone) return;
    setSmsState({ kind: "sending" });
    const msg = `Join ${shgName} on SakhiSetu! Group Code: ${shgCode} | Link: ${fullUrl}`;
    try {
      const res = await fetch("/api/send-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: cleanPhone, message: msg }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setSmsState({ kind: "err", text: data.error || "Could not send invite SMS (check SMS gateway)." });
        return;
      }
      setSmsState({ kind: "ok", text: `Invite link & SHG code sent to ${cleanPhone}!` });
      setPhone("");
    } catch {
      setSmsState({ kind: "err", text: "Network error while sending invite SMS." });
    }
  }

  return (
    <Card
      tone="today"
      title="Invite New Members (Join Link or SHG Code)"
      subtitle="Share your SHG Group Code or send a direct registration link"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-[10px] border border-line bg-white p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">SHG Group Code</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="font-mono text-xl font-bold tracking-wider text-teal">{shgCode}</span>
            <button
              type="button"
              onClick={() => void copy("code", shgCode)}
              className="min-h-[36px] rounded-[8px] border border-teal bg-white px-3 text-xs font-bold text-teal hover:bg-[#eef5f3]"
            >
              {copied === "code" ? "✓ Copied" : "Copy Code"}
            </button>
          </div>
        </div>

        <div className="rounded-[10px] border border-line bg-white p-3">
          <p className="text-xs font-bold uppercase tracking-wide text-muted">Direct Join Link</p>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="truncate font-mono text-xs text-ink" title={fullUrl}>
              {invitePath}
            </span>
            <button
              type="button"
              onClick={() => void copy("link", fullUrl)}
              className="min-h-[36px] shrink-0 rounded-[8px] border border-teal bg-teal px-3 text-xs font-bold text-white hover:bg-teal-dark"
            >
              {copied === "link" ? "✓ Copied Link" : "Copy Join Link"}
            </button>
          </div>
        </div>
      </div>

      <form onSubmit={sendInviteSms} className="mt-3 flex flex-wrap items-end gap-2">
        <label className="min-w-[200px] flex-1">
          <span className="mb-1 block text-xs font-bold text-ink">Send Join Link via SMS</span>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="Member mobile number (e.g. 9876543210)"
            required
            className={inputClass}
          />
        </label>
        <button
          type="submit"
          disabled={smsState.kind === "sending"}
          className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark disabled:opacity-60"
        >
          {smsState.kind === "sending" ? "Sending..." : "Send Invite Link"}
        </button>
      </form>
      {smsState.text ? (
        <p className={`mt-2 text-xs font-semibold ${smsState.kind === "err" ? "text-danger" : "text-teal"}`}>
          {smsState.text}
        </p>
      ) : null}
    </Card>
  );
}
