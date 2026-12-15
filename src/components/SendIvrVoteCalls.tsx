"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { waitForIvrCallCompletion } from "@/lib/ivr/poll-call";
import { phoneTail10 } from "@/lib/phone";

type NonVoter = {
  id: string;
  name: string;
  phone: string;
};

export function SendIvrVoteCalls({
  orderId,
  orderCode,
  orderTitle,
  estimatedMemberPayPaise = 0,
  locale,
  nonVoters,
}: {
  orderId: string;
  orderCode: string;
  orderTitle: string;
  estimatedMemberPayPaise?: number;
  locale: string;
  nonVoters: NonVoter[];
}) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<string[]>(() => nonVoters.map((m) => m.id));
  const [busy, setBusy] = useState(false);
  const [statusByPhone, setStatusByPhone] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<string | null>(null);
  const lastSeenVoteKeyRef = useRef<string>("");

  useEffect(() => {
    if (nonVoters.length === 0) return;

    const nonVoterDigits = new Map<string, string>();
    for (const m of nonVoters) {
      const d = phoneTail10(m.phone);
      if (d) nonVoterDigits.set(d, m.phone);
    }

    let cancelled = false;
    async function poll() {
      if (cancelled || (typeof document !== "undefined" && document.hidden)) return;
      try {
        const res = await fetch("/api/ivr/status", { cache: "no-store" });
        const json = (await res.json()) as {
          ok?: boolean;
          statuses?: { id: string; phone: string; stage: string; digit?: string; updatedAt: string }[];
        };
        if (!cancelled && json.ok && Array.isArray(json.statuses)) {
          const updates: Record<string, string> = {};
          const voteKeys: string[] = [];
          for (const st of json.statuses) {
            const d = phoneTail10(st.phone);
            const rawPhone = nonVoterDigits.get(d);
            if (!rawPhone) continue;
            updates[rawPhone] = st.stage;
            if (st.digit === "1" || st.digit === "2") {
              voteKeys.push(`${st.id}:${st.digit}:${st.updatedAt}`);
            }
          }
          if (Object.keys(updates).length > 0) {
            setStatusByPhone((prev) => ({ ...prev, ...updates }));
          }
          const nextKey = voteKeys.join("|");
          if (nextKey && nextKey !== lastSeenVoteKeyRef.current) {
            lastSeenVoteKeyRef.current = nextKey;
            router.refresh();
          }
        }
      } catch {
        // ignore transient poll errors
      }
    }

    const interval = setInterval(() => {
      void poll();
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [nonVoters, router]);

  if (nonVoters.length === 0) {
    return (
      <p className="mt-2 text-xs font-semibold text-success">
        All active members have voted.
      </p>
    );
  }

  const ivrLocale = locale === "hi" || locale === "kn" ? locale : "en";
  const shareRupees = Math.max(0, Math.round(estimatedMemberPayPaise / 100));
  const promptText =
    ivrLocale === "hi"
      ? `ऑर्डर ${orderCode}: ${orderTitle}। यदि यह मंज़ूर होता है, तो आपको लगभग ${shareRupees} रुपये मिलेंगे। कृपया अपना विकल्प बोलें: हाँ या नहीं।`
      : ivrLocale === "kn"
        ? `ಆರ್ಡರ್ ${orderCode}: ${orderTitle}. ಇದನ್ನು ಒಪ್ಪಿದರೆ, ನಿಮಗೆ ಸುಮಾರು ${shareRupees} ರೂಪಾಯಿ ಸಿಗುತ್ತದೆ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಹೇಳಿ: ಹೌದು ಅಥವಾ ಇಲ್ಲ.`
        : `Order ${orderCode}: ${orderTitle}. If approved, you will earn about ${shareRupees} rupees for your share. Please say your option: Yes or No.`;
  const selectedMembers = nonVoters.filter((m) => selectedIds.includes(m.id));

  function toggleMember(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function callMember(member: NonVoter) {
    setStatusByPhone((prev) => ({ ...prev, [member.phone]: "Calling…" }));
    try {
      const res = await fetch("/api/ivr/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: member.phone,
          orderId,
          locale: ivrLocale,
          promptText,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setStatusByPhone((prev) => ({
          ...prev,
          [member.phone]: json.error ?? "Call failed",
        }));
        return false;
      }
      setStatusByPhone((prev) => ({ ...prev, [member.phone]: "IVR call sent" }));
      return true;
    } catch {
      setStatusByPhone((prev) => ({ ...prev, [member.phone]: "Network error" }));
      return false;
    }
  }

  async function callSelectedOneByOne() {
    if (selectedMembers.length === 0) return;
    setBusy(true);
    setSummary(null);
    let sent = 0;
    for (let i = 0; i < selectedMembers.length; i += 1) {
      const member = selectedMembers[i]!;
      const startedAt = Date.now();
      setSummary(`Calling ${i + 1} of ${selectedMembers.length}: ${member.name} (${member.phone})…`);
      const ok = await callMember(member);
      if (ok) {
        sent += 1;
        if (i < selectedMembers.length - 1) {
          setSummary(`Waiting for ${member.name} to answer/vote before calling next…`);
          await waitForIvrCallCompletion(member.phone, startedAt);
        }
      }
    }
    setBusy(false);
    setSummary(`Finished one-by-one calls: ${sent} of ${selectedMembers.length} sent.`);
  }

  async function recordDtmf(member: NonVoter, digit: "1" | "2") {
    setStatusByPhone((prev) => ({ ...prev, [member.phone]: "Saving vote…" }));
    try {
      const res = await fetch("/api/ivr/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          callerPhone: member.phone,
          callId: `manual-dtmf-${member.id}-${Date.now()}`,
          digit,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (res.ok && json.ok) {
        setStatusByPhone((prev) => ({
          ...prev,
          [member.phone]: digit === "1" ? "Voted YES (1)" : "Voted NO (2)",
        }));
        router.refresh();
      } else {
        setStatusByPhone((prev) => ({
          ...prev,
          [member.phone]: json.message ?? "Failed",
        }));
      }
    } catch {
      setStatusByPhone((prev) => ({ ...prev, [member.phone]: "Network error" }));
    }
  }

  return (
    <div className="mt-3 rounded-[10px] border border-line bg-surface-low p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-ink">
            {nonVoters.length} member(s) have not voted yet ({selectedMembers.length} selected)
          </p>
          <p className="text-xs text-muted">
            Select members below and start — calls go out one by one so they can press 1 (YES) or 2 (NO).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setSelectedIds(
                selectedMembers.length === nonVoters.length ? [] : nonVoters.map((m) => m.id),
              )
            }
            className="min-h-[38px] rounded-[8px] border border-line bg-white px-3 text-xs font-semibold text-ink"
          >
            {selectedMembers.length === nonVoters.length ? "Clear All" : "Select All"}
          </button>
          <button
            type="button"
            disabled={busy || selectedMembers.length === 0}
            onClick={callSelectedOneByOne}
            className="min-h-[44px] rounded-[8px] border border-teal bg-teal px-4 text-sm font-bold text-white hover:bg-teal-dark disabled:opacity-50"
          >
            {busy ? "Calling one by one…" : `📞 Start IVR Calls (${selectedMembers.length} selected)`}
          </button>
        </div>
      </div>
      {summary ? <p className="mt-2 text-xs font-semibold text-teal">{summary}</p> : null}
      <ul className="mt-2.5 divide-y divide-line rounded-[8px] border border-line bg-white">
        {nonVoters.map((member) => (
          <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
            <label className="flex cursor-pointer items-center gap-2">
              <input
                type="checkbox"
                checked={selectedIds.includes(member.id)}
                onChange={() => toggleMember(member.id)}
                className="h-4 w-4"
              />
              <span className="font-semibold text-ink">{member.name}</span>
              <span className="font-mono text-muted">{member.phone}</span>
              {statusByPhone[member.phone] ? (
                <span className="font-semibold text-teal">· {statusByPhone[member.phone]}</span>
              ) : null}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void callMember(member)}
                className="min-h-[34px] rounded-[6px] border border-teal bg-white px-2.5 font-semibold text-teal hover:bg-[#eef5f3]"
              >
                📞 Call
              </button>
              <button
                type="button"
                onClick={() => void recordDtmf(member, "1")}
                className="min-h-[34px] rounded-[6px] border border-success bg-white px-2 font-semibold text-success"
                title="Test DTMF 1 (YES)"
              >
                1 (YES)
              </button>
              <button
                type="button"
                onClick={() => void recordDtmf(member, "2")}
                className="min-h-[34px] rounded-[6px] border border-danger bg-white px-2 font-semibold text-danger"
                title="Test DTMF 2 (NO)"
              >
                2 (NO)
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
