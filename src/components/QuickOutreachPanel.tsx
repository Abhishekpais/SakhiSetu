"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AudioButton } from "@/components/AudioButton";
import { Card, inputClass } from "@/components/ui";
import { useSpeechInput } from "@/hooks/useSpeechInput";
import { waitForIvrCallCompletion } from "@/lib/ivr/poll-call";
import { computeSmsSegments } from "@/lib/sms-segments";

type StatusState = {
  kind: "idle" | "sending" | "ok" | "err";
  text?: string;
};

type OrderOption = {
  id: string;
  code: string;
  title: string;
  estimatedMemberPayPaise?: number;
  voteStatus?: string | null;
  votedMemberIds?: string[];
};

type MemberContact = {
  id: string;
  name: string;
  phone: string;
  phoneMasked: string;
  phoneType?: "SMARTPHONE" | "KEYPAD";
};

type DeliveryResult = {
  phone: string;
  ok: boolean;
  gatewayStatus?: number;
  error?: string;
};

type SpeechLocale = "auto" | "en" | "hi" | "kn" | "ta" | "te" | "mr" | "bn" | "gu" | "ml" | "pa" | "or" | "as";

const SPEECH_LANG_MAP: Record<SpeechLocale, string> = {
  auto: "en-IN",
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
  ta: "ta-IN",
  te: "te-IN",
  mr: "mr-IN",
  bn: "bn-IN",
  gu: "gu-IN",
  ml: "ml-IN",
  pa: "pa-IN",
  or: "or-IN",
  as: "as-IN",
};

const LANG_LABEL: Record<SpeechLocale, string> = {
  auto: "Auto-detect / Any Language",
  en: "English (en-IN)",
  hi: "हिन्दी (hi-IN)",
  kn: "ಕನ್ನಡ (kn-IN)",
  ta: "தமிழ் — Tamil (ta-IN)",
  te: "తెలుగు — Telugu (te-IN)",
  mr: "मराठी — Marathi (mr-IN)",
  bn: "বাংলা — Bengali (bn-IN)",
  gu: "ગુજરાતી — Gujarati (gu-IN)",
  ml: "മലയാളം — Malayalam (ml-IN)",
  pa: "ਪੰਜਾਬੀ — Punjabi (pa-IN)",
  or: "ଓଡ଼ିଆ — Odia (or-IN)",
  as: "অসমীয়া — Assamese (as-IN)",
};

type SampleVoteOption = {
  id: string;
  orderId: string;
  orderCode: string;
  orderTitle: string;
  estimatedMemberPayPaise?: number;
  kind: string;
  question: string;
  votedMemberIds: string[];
};

type SampleTaskOption = {
  id: string;
  orderId: string;
  orderCode: string;
  orderTitle: string;
  memberId: string;
  memberName: string;
  assignedUnits: number;
  completedUnits: number;
};

export function QuickOutreachPanel({
  orders = [],
  sampleVotes = [],
  sampleTasks = [],
  members = [],
  initialOrderId,
  initialPurpose,
}: {
  orders?: OrderOption[];
  sampleVotes?: SampleVoteOption[];
  sampleTasks?: SampleTaskOption[];
  members?: MemberContact[];
  initialOrderId?: string;
  initialPurpose?: "vote" | "sample_vote" | "units" | "sample_units";
}) {
  const router = useRouter();
  const [smsPhone, setSmsPhone] = useState("");
  const [selectedPhones, setSelectedPhones] = useState<string[]>([]);
  const [smsLocale, setSmsLocale] = useState<SpeechLocale>("en");
  const [spokenIntent, setSpokenIntent] = useState("");
  const [smsMessage, setSmsMessage] = useState("");
  const [smsEditable, setSmsEditable] = useState(true);
  const [draftingSms, setDraftingSms] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [smsStatus, setSmsStatus] = useState<StatusState>({ kind: "idle" });
  const [deliveryResults, setDeliveryResults] = useState<DeliveryResult[]>([]);
  const [dltNotice, setDltNotice] = useState<string | null>(null);
  const [proofreadingTarget, setProofreadingTarget] = useState<"sms" | "ivr" | null>(null);

  const defaultOrder =
    (initialOrderId ? orders.find((o) => o.id === initialOrderId) : undefined) ??
    orders.find((o) => o.voteStatus === "OPEN") ??
    orders[0];
  const [ivrPhone, setIvrPhone] = useState("");
  const [ivrOrderId, setIvrOrderId] = useState(defaultOrder?.id ?? initialOrderId ?? "");
  const [selectedIvrPhones, setSelectedIvrPhones] = useState<string[]>(() => {
    const voted = new Set(defaultOrder?.votedMemberIds ?? []);
    return members.filter((m) => m.phone && !voted.has(m.id)).map((m) => m.phone);
  });
  const [ivrPrompt, setIvrPrompt] = useState(() => {
    const share = Math.max(0, Math.round((defaultOrder?.estimatedMemberPayPaise ?? 0) / 100));
    return defaultOrder && share > 0
      ? `Order ${defaultOrder.code}: ${defaultOrder.title}. You will earn about ${share} rupees for your share. Please say your option: Yes or No.`
      : "Please say your option: Yes or No.";
  });
  const [ivrPurpose, setIvrPurpose] = useState<"vote" | "sample_vote" | "units" | "sample_units">(
    initialPurpose ?? "vote",
  );
  const [ivrUnitsInput, setIvrUnitsInput] = useState("5");
  const [ivrLocale, setIvrLocale] = useState<"en" | "hi" | "kn">("en");
  const [ivrStatus, setIvrStatus] = useState<StatusState>({ kind: "idle" });
  const [drafting, setDrafting] = useState(false);
  const [ivrCallLogs, setIvrCallLogs] = useState<
    { id: string; phone: string; stage: string; digit?: string; reason?: string; updatedAt: string }[]
  >([]);
  const [simSteps, setSimSteps] = useState<{ step: string; xml: string }[]>([]);
  const [simLoading, setSimLoading] = useState(false);

  async function refreshIvrStatuses() {
    try {
      const res = await fetch("/api/ivr/status");
      const json = (await res.json()) as {
        ok?: boolean;
        statuses?: { id: string; phone: string; stage: string; digit?: string; reason?: string; updatedAt: string }[];
      };
      if (json.ok && json.statuses) {
        setIvrCallLogs(json.statuses);
        if (json.statuses.some((s) => Boolean(s.digit))) {
          router.refresh();
        }
      }
    } catch {
      // ignore transient poll errors
    }
  }

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === ivrOrderId) ?? null,
    [orders, ivrOrderId],
  );
  const votedMemberIdSet = useMemo(
    () => new Set(selectedOrder?.votedMemberIds ?? []),
    [selectedOrder],
  );
  const nonVoterMembers = useMemo(
    () => members.filter((m) => m.phone && !votedMemberIdSet.has(m.id)),
    [members, votedMemberIdSet],
  );
  const ivrQueueTargets = useMemo(() => {
    const nonVoterPhones = new Set(nonVoterMembers.map((m) => m.phone));
    const list = selectedIvrPhones.filter((p) => nonVoterPhones.has(p) || votedMemberIdSet.size === 0);
    const extra = ivrPhone.trim();
    if (extra && !list.includes(extra)) list.push(extra);
    return list;
  }, [selectedIvrPhones, nonVoterMembers, votedMemberIdSet, ivrPhone]);

  function toggleIvrMemberPhone(phone: string) {
    setSelectedIvrPhones((prev) =>
      prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone],
    );
  }

  function handleIvrOrderChange(nextOrderId: string) {
    setIvrOrderId(nextOrderId);
    const nextOrder = orders.find((o) => o.id === nextOrderId);
    const nextVoted = new Set(nextOrder?.votedMemberIds ?? []);
    setSelectedIvrPhones(members.filter((m) => m.phone && !nextVoted.has(m.id)).map((m) => m.phone));
  }

  async function handleSimulateIvrUnits() {
    const targetPhone = ivrPhone.trim() || ivrQueueTargets[0] || members[0]?.phone;
    if (!targetPhone) {
      setIvrStatus({ kind: "err", text: "Select a member or enter a phone number first." });
      return;
    }
    setSimLoading(true);
    try {
      const res = await fetch("/api/ivr/units", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callerPhone: targetPhone,
          orderId: ivrOrderId || undefined,
          mode: ivrPurpose === "sample_units" ? "sample" : "bulk",
          units: Number(ivrUnitsInput) || 1,
          callId: `sim-units-${Date.now()}`,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        memberName?: string;
        orderCode?: string;
        units?: number;
        unitLabel?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setIvrStatus({ kind: "err", text: json.error ?? "Failed to record IVR units" });
      } else {
        setIvrStatus({
          kind: "ok",
          text: `Recorded ${json.units} ${json.unitLabel ?? "units"} via IVR for ${json.memberName} (${json.orderCode}) — member list updated!`,
        });
        await refreshIvrStatuses();
        router.refresh();
      }
    } catch {
      setIvrStatus({ kind: "err", text: "Could not record IVR units" });
    } finally {
      setSimLoading(false);
    }
  }

  async function handleSimulateIvr(digit: "1" | "2" = "1") {
    setSimLoading(true);
    try {
      const targetPhone = ivrPhone.trim() || ivrQueueTargets[0] || undefined;
      const res = await fetch("/api/ivr/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: ivrPrompt || "Please confirm your vote.",
          locale: ivrLocale,
          digit,
          orderId: ivrOrderId || undefined,
          callerPhone: targetPhone,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; steps?: { step: string; xml: string }[] };
      if (json.ok && json.steps) setSimSteps(json.steps);
      await refreshIvrStatuses();
      router.refresh();
    } finally {
      setSimLoading(false);
    }
  }

  const segmentInfo = useMemo(() => computeSmsSegments(smsMessage), [smsMessage]);

  const allRecipients = useMemo(() => {
    const extra = smsPhone.trim() ? [smsPhone.trim()] : [];
    return Array.from(new Set([...selectedPhones, ...extra]));
  }, [selectedPhones, smsPhone]);

  async function draftSmsFromIntent(intentText: string, targetLocale: SpeechLocale) {
    const clean = intentText.trim();
    if (!clean) {
      setVoiceError("Please speak or type your message intent first.");
      return;
    }
    setVoiceError(null);
    setDraftingSms(true);
    try {
      const res = await fetch("/api/leader/draft-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spokenText: clean,
          locale: targetLocale,
          orderId: ivrOrderId || undefined,
          mode: "draft",
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (json.ok && json.message) {
        setSmsMessage(json.message);
        setSmsEditable(false);
      } else {
        setVoiceError("Could not draft SMS. You can type or edit the message directly below.");
      }
    } catch {
      setVoiceError("Network error while drafting SMS. You can type the message manually below.");
    } finally {
      setDraftingSms(false);
    }
  }

  async function fixGrammar(target: "sms" | "ivr") {
    const rawText = (target === "sms" ? smsMessage || spokenIntent : ivrPrompt).trim();
    if (!rawText) return;
    setProofreadingTarget(target);
    if (target === "sms") setVoiceError(null);
    try {
      const res = await fetch("/api/leader/draft-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spokenText: rawText,
          locale: "auto",
          mode: "proofread",
        }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (json.ok && json.message) {
        if (target === "sms") {
          setSmsMessage(json.message);
        } else {
          setIvrPrompt(json.message);
        }
      }
    } finally {
      setProofreadingTarget(null);
    }
  }

  const smsSpeech = useSpeechInput({
    lang: SPEECH_LANG_MAP[smsLocale],
    onTranscript: (transcript) => {
      setSpokenIntent(transcript);
      void draftSmsFromIntent(transcript, smsLocale);
    },
  });

  const ivrSpeech = useSpeechInput({
    lang: SPEECH_LANG_MAP[ivrLocale],
    onTranscript: async (transcript) => {
      setIvrPrompt(transcript);
      setProofreadingTarget("ivr");
      try {
        const res = await fetch("/api/leader/draft-message", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            spokenText: transcript,
            locale: ivrLocale,
            mode: "proofread",
          }),
        });
        const json = (await res.json()) as { ok?: boolean; message?: string };
        if (json.ok && json.message) setIvrPrompt(json.message);
      } finally {
        setProofreadingTarget(null);
      }
    },
  });

  const listening = smsSpeech.listening;
  const voiceError = smsSpeech.error;
  const setVoiceError = smsSpeech.setError;
  const toggleMic = smsSpeech.toggle;

  function handleLanguageChange(nextLocale: SpeechLocale) {
    setSmsLocale(nextLocale);
    if (spokenIntent.trim()) {
      void draftSmsFromIntent(spokenIntent, nextLocale);
    }
  }

  function toggleMemberPhone(phone: string) {
    setSelectedPhones((prev) =>
      prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone],
    );
  }

  function requestSendConfirmation(e: React.FormEvent) {
    e.preventDefault();
    setSmsStatus({ kind: "idle" });
    setDeliveryResults([]);
    if (allRecipients.length === 0) {
      setSmsStatus({
        kind: "err",
        text: "Select at least one member or enter a phone number before sending.",
      });
      return;
    }
    if (!smsMessage.trim()) {
      setSmsStatus({ kind: "err", text: "SMS message cannot be empty." });
      return;
    }
    setConfirmOpen(true);
  }

  async function confirmAndSendSms() {
    setConfirmOpen(false);
    setSmsStatus({ kind: "sending", text: `Sending SMS to ${allRecipients.length} recipient(s)...` });
    setDeliveryResults([]);
    setDltNotice(null);
    try {
      const res = await fetch("/api/send-sms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phones: allRecipients, message: smsMessage }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        allOk?: boolean;
        error?: string;
        gatewayStatus?: number;
        results?: DeliveryResult[];
        dltNotice?: string | null;
      };
      if (json.results) setDeliveryResults(json.results);
      if (json.dltNotice) setDltNotice(json.dltNotice);

      if (!res.ok || !json.ok) {
        setSmsStatus({ kind: "err", text: json.error ?? `Failed (${res.status})` });
        return;
      }
      const sentCount = (json.results ?? []).filter((r) => r.ok).length || allRecipients.length;
      setSmsStatus({
        kind: "ok",
        text: `Delivered to ${sentCount}/${allRecipients.length} recipient(s) (status ${json.gatewayStatus ?? 202}).`,
      });
    } catch (error) {
      setSmsStatus({
        kind: "err",
        text: error instanceof Error ? error.message : "Network error",
      });
    }
  }

  async function handleGenerateAiMessage() {
    setDrafting(true);
    try {
      const res = await fetch("/api/leader/draft-message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: ivrOrderId || undefined, locale: ivrLocale }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (json.ok && json.message) {
        setIvrPrompt(json.message);
        setSmsMessage(json.message);
      }
    } finally {
      setDrafting(false);
    }
  }

  async function handleStartIvr(e: React.FormEvent) {
    e.preventDefault();
    const targets = ivrQueueTargets;
    if (targets.length === 0) {
      setIvrStatus({ kind: "err", text: "Select at least one non-voter or enter a phone number." });
      return;
    }

    let sent = 0;
    let failed = 0;
    let lastError = "";
    for (let index = 0; index < targets.length; index += 1) {
      const phone = targets[index]!;
      const startedAt = Date.now();
      const member = members.find((m) => m.phone === phone);
      const label = member ? `${member.name} (${phone})` : phone;
      setIvrStatus({
        kind: "sending",
        text: `Calling ${index + 1} of ${targets.length}: ${label}...`,
      });
      let callOk = false;
      try {
        const res = await fetch("/api/ivr/call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            phone,
            orderId: ivrOrderId || undefined,
            promptText: ivrPrompt,
            locale: ivrLocale,
            mode: ivrPurpose,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (res.ok && json.ok) {
          sent += 1;
          callOk = true;
        } else {
          failed += 1;
          if (json.error) lastError = json.error;
        }
      } catch (err) {
        failed += 1;
        lastError = err instanceof Error ? err.message : "Network error";
      }
      await refreshIvrStatuses();
      if (callOk && index < targets.length - 1) {
        await waitForIvrCallCompletion(phone, startedAt);
        await refreshIvrStatuses();
      }
    }

    setIvrStatus({
      kind: sent > 0 ? "ok" : "err",
      text: `Completed one-by-one IVR calls: ${sent} sent${failed > 0 ? `, ${failed} failed` : ""}.${failed > 0 && lastError ? ` (${lastError})` : ""}`,
    });
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Card title="Voice-to-SMS (AI Draft + Android SMSGate)">
        <form onSubmit={requestSendConfirmation} className="space-y-3">
          <div className="flex flex-wrap items-end gap-2">
            <label className="min-w-[160px] flex-1">
              <span className="mb-1 block text-xs font-bold text-ink">Language (Speech & SMS)</span>
              <select
                name="smsLocale"
                value={smsLocale}
                onChange={(e) => handleLanguageChange(e.target.value as SpeechLocale)}
                className={inputClass}
              >
                <option value="auto">{LANG_LABEL.auto}</option>
                <option value="en">{LANG_LABEL.en}</option>
                <option value="hi">{LANG_LABEL.hi}</option>
                <option value="kn">{LANG_LABEL.kn}</option>
                <optgroup label="Other Indian Languages">
                  <option value="ta">{LANG_LABEL.ta}</option>
                  <option value="te">{LANG_LABEL.te}</option>
                  <option value="mr">{LANG_LABEL.mr}</option>
                  <option value="bn">{LANG_LABEL.bn}</option>
                  <option value="gu">{LANG_LABEL.gu}</option>
                  <option value="ml">{LANG_LABEL.ml}</option>
                  <option value="pa">{LANG_LABEL.pa}</option>
                  <option value="or">{LANG_LABEL.or}</option>
                  <option value="as">{LANG_LABEL.as}</option>
                </optgroup>
              </select>
            </label>
            <button
              type="button"
              onClick={toggleMic}
              className={`min-h-[44px] rounded-[8px] border px-3.5 text-sm font-bold transition-colors ${
                listening
                  ? "border-red-600 bg-red-600 text-white"
                  : "border-teal bg-surface-low text-teal hover:bg-teal hover:text-white"
              }`}
            >
              {listening ? "⏹ Stop Mic" : "🎙 Speak SMS"}
            </button>
          </div>

          {(sampleVotes.length > 0 || sampleTasks.length > 0) ? (
            <div className="flex flex-wrap gap-2">
              {orders.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const ord = selectedOrder ?? orders[0]!;
                    const share = Math.max(0, Math.round((ord.estimatedMemberPayPaise ?? 0) / 100));
                    const voted = new Set(ord.votedMemberIds ?? []);
                    setSelectedPhones(members.filter((m) => m.phone && !voted.has(m.id)).map((m) => m.phone));
                    setSmsMessage(
                      `SakhiSetu Vote (${ord.code}): ${ord.title}. Your estimated share: Rs.${share}. Please vote Yes or No in SakhiSetu.`,
                    );
                    setSmsEditable(true);
                  }}
                  className="rounded-[8px] border border-teal bg-surface-low px-2.5 py-1 text-xs font-semibold text-teal hover:bg-teal hover:text-white"
                >
                  + Order Vote SMS
                </button>
              ) : null}
              {sampleVotes.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const sv = sampleVotes[0]!;
                    const share = Math.max(0, Math.round((sv.estimatedMemberPayPaise ?? 0) / 100));
                    const voted = new Set(sv.votedMemberIds);
                    setSelectedPhones(members.filter((m) => m.phone && !voted.has(m.id)).map((m) => m.phone));
                    setSmsMessage(
                      `SakhiSetu Sample Vote (${sv.orderCode}): ${sv.question} Your estimated share: Rs.${share}. Please vote Yes or No.`,
                    );
                    setSmsEditable(true);
                  }}
                  className="rounded-[8px] border border-teal bg-surface-low px-2.5 py-1 text-xs font-semibold text-teal hover:bg-teal hover:text-white"
                >
                  + Sample Vote SMS ({sampleVotes.length})
                </button>
              ) : null}
              {sampleTasks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    const st = sampleTasks[0]!;
                    const phones = sampleTasks
                      .filter((t) => t.orderId === st.orderId)
                      .map((t) => members.find((m) => m.id === t.memberId)?.phone)
                      .filter((p): p is string => Boolean(p));
                    if (phones.length > 0) setSelectedPhones(phones);
                    setSmsMessage(`SakhiSetu Sample Update (${st.orderCode}): Please update your completed sample units (${st.completedUnits}/${st.assignedUnits}) for ${st.orderTitle}.`);
                    setSmsEditable(true);
                  }}
                  className="rounded-[8px] border border-teal bg-surface-low px-2.5 py-1 text-xs font-semibold text-teal hover:bg-teal hover:text-white"
                >
                  + Sample Units SMS ({sampleTasks.length})
                </button>
              ) : null}
            </div>
          ) : null}

          {voiceError ? (
            <p className="rounded-[8px] border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
              {voiceError}
            </p>
          ) : null}

          <div className="space-y-1.5">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-muted">
                Spoken intent / typing fallback
              </span>
              <div className="flex gap-2">
                <input
                  name="spokenIntent"
                  type="text"
                  value={spokenIntent}
                  onChange={(e) => setSpokenIntent(e.target.value)}
                  placeholder='e.g. "Tell all members the meeting is tomorrow at 5 PM"'
                  className={inputClass}
                />
                <button
                  type="button"
                  disabled={draftingSms || !spokenIntent.trim()}
                  onClick={() => void draftSmsFromIntent(spokenIntent, smsLocale)}
                  className="shrink-0 rounded-[8px] border border-teal bg-white px-3 text-xs font-bold text-teal hover:bg-surface-low disabled:opacity-50"
                >
                  {draftingSms ? "Drafting..." : "AI Draft"}
                </button>
              </div>
            </label>
          </div>

          <div>
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-ink">SMS Draft</span>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={proofreadingTarget === "sms" || (!smsMessage.trim() && !spokenIntent.trim())}
                  onClick={() => void fixGrammar("sms")}
                  className="rounded-[6px] border border-teal bg-surface-low px-2 py-1 text-xs font-semibold text-teal hover:bg-teal hover:text-white disabled:opacity-50"
                >
                  {proofreadingTarget === "sms" ? "Fixing..." : "✨ Fix Grammar"}
                </button>
                {smsMessage.trim() ? (
                  <AudioButton
                    text={smsMessage}
                    locale={smsLocale === "auto" ? "en" : smsLocale}
                    label="Listen"
                  />
                ) : null}
                <button
                  type="button"
                  disabled={draftingSms || !spokenIntent.trim()}
                  onClick={() => void draftSmsFromIntent(spokenIntent, smsLocale)}
                  className="rounded-[6px] border border-line bg-white px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-low disabled:opacity-50"
                >
                  Regenerate
                </button>
                <button
                  type="button"
                  onClick={() => setSmsEditable((v) => !v)}
                  className="rounded-[6px] border border-line bg-white px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-low"
                >
                  {smsEditable ? "Lock" : "Edit"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next: SpeechLocale =
                      smsLocale === "en" ? "hi" : smsLocale === "hi" ? "kn" : "en";
                    handleLanguageChange(next);
                  }}
                  className="rounded-[6px] border border-line bg-white px-2 py-1 text-xs font-semibold text-ink hover:bg-surface-low"
                >
                  Change language
                </button>
              </div>
            </div>
            <textarea
              name="smsMessage"
              required
              rows={3}
              readOnly={!smsEditable}
              value={smsMessage}
              onChange={(e) => setSmsMessage(e.target.value)}
              placeholder="Spoken draft will appear here, or type SMS..."
              className={`${inputClass} ${!smsEditable ? "bg-surface-low" : ""}`}
            />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>
                {segmentInfo.charCount} chars · {segmentInfo.segments} SMS segment
                {segmentInfo.segments === 1 ? "" : "s"} ({segmentInfo.encoding},{" "}
                {segmentInfo.perSegmentLimit}/seg)
              </span>
              {segmentInfo.isUnicode ? (
                <span className="font-semibold text-amber-800">
                  Unicode (Hindi/Kannada): shorter segment limit
                </span>
              ) : null}
            </div>
          </div>

          {members.length > 0 ? (
            <div className="rounded-[8px] border border-line bg-surface-low p-2.5">
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-xs font-bold text-ink">
                  Recipients ({allRecipients.length} selected)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setSelectedPhones((prev) =>
                      prev.length === members.length ? [] : members.map((m) => m.phone),
                    )
                  }
                  className="text-xs font-semibold text-teal underline"
                >
                  {selectedPhones.length === members.length ? "Clear all" : "Select all"}
                </button>
              </div>
              <div className="grid max-h-28 gap-1.5 overflow-y-auto sm:grid-cols-2">
                {members.map((m) => (
                  <label
                    key={m.id}
                    className="flex cursor-pointer items-center gap-2 rounded border border-line bg-white px-2 py-1 text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={selectedPhones.includes(m.phone)}
                      onChange={() => toggleMemberPhone(m.phone)}
                    />
                    <span className="truncate font-medium text-ink">{m.name}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink">
              Additional phone number (optional if members selected)
            </span>
            <input
              name="smsPhone"
              type="tel"
              value={smsPhone}
              onChange={(e) => setSmsPhone(e.target.value)}
              placeholder="+917019203143"
              className={inputClass}
            />
          </label>

          {confirmOpen ? (
            <div className="space-y-2 rounded-[8px] border-2 border-amber-500 bg-amber-50 p-3">
              <p className="text-sm font-bold text-ink">
                This will send to {allRecipients.length} recipient{allRecipients.length === 1 ? "" : "s"}.
                Continue?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void confirmAndSendSms()}
                  className="rounded-[8px] bg-teal px-3.5 py-2 text-xs font-bold text-white"
                >
                  Confirm & Send
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmOpen(false)}
                  className="rounded-[8px] border border-line bg-white px-3.5 py-2 text-xs font-semibold text-ink"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="submit"
              data-sakhi-id="sms-send-btn"
              disabled={smsStatus.kind === "sending" || allRecipients.length === 0}
              className="min-h-[44px] w-full rounded-[8px] border border-teal bg-teal px-4 font-semibold text-white transition-colors duration-[120ms] hover:bg-teal-dark disabled:opacity-60"
            >
              {smsStatus.kind === "sending"
                ? "Sending..."
                : `Send SMS (${allRecipients.length} selected)`}
            </button>
          )}

          {smsStatus.text ? (
            <p
              className={`text-sm font-medium ${
                smsStatus.kind === "err" ? "text-red-700" : "text-teal"
              }`}
            >
              {smsStatus.text}
            </p>
          ) : null}

          {dltNotice ? <p className="text-xs text-muted">{dltNotice}</p> : null}

          {deliveryResults.length > 0 ? (
            <ul className="space-y-1 rounded-[8px] border border-line bg-surface-low p-2 text-xs">
              {deliveryResults.map((r) => (
                <li key={r.phone} className="flex items-center justify-between gap-2">
                  <span className="font-mono">{r.phone}</span>
                  <span className={r.ok ? "font-semibold text-teal" : "font-semibold text-red-700"}>
                    {r.ok ? `Sent (${r.gatewayStatus ?? 202})` : `Failed: ${r.error ?? "error"}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </form>
      </Card>

      <Card title="Voice + DTMF IVR Call (Self-Hosted LiveKit + FreeSWITCH)">
        <form onSubmit={handleStartIvr} className="space-y-3">
          {orders.length > 0 ? (
            <label className="block">
              <span className="mb-1 block text-sm font-bold text-ink">Order (for vote tracking)</span>
              <select
                name="ivrOrderId"
                value={ivrOrderId}
                onChange={(e) => handleIvrOrderChange(e.target.value)}
                className={inputClass}
              >
                {orders.map((order) => (
                  <option key={order.id} value={order.id}>
                    {order.code} — {order.title} {order.voteStatus === "OPEN" ? "(Voting Open)" : ""}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {members.length > 0 ? (
            <div>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-ink">
                  Select people to call one by one ({ivrQueueTargets.length} queued)
                </span>
                <div className="flex gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedIvrPhones(nonVoterMembers.map((m) => m.phone))}
                    className="font-semibold text-teal underline"
                  >
                    Select Non-Voters ({nonVoterMembers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIvrPhones([])}
                    className="font-semibold text-muted underline"
                  >
                    Clear
                  </button>
                </div>
              </div>
              <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto rounded-[8px] border border-line bg-surface-low p-2 sm:grid-cols-2">
                {members.map((member) => {
                  const hasVoted = votedMemberIdSet.has(member.id);
                  const checked = selectedIvrPhones.includes(member.phone);
                  return (
                    <label
                      key={member.id}
                      className={`flex items-center justify-between gap-2 rounded bg-white px-2 py-1.5 text-xs ${
                        hasVoted ? "opacity-60" : "cursor-pointer"
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={hasVoted}
                          onChange={() => toggleIvrMemberPhone(member.phone)}
                          className="h-4 w-4"
                        />
                        <span className="truncate font-medium text-ink">
                          {member.name} ({member.phoneMasked}){" "}
                          <span className="text-[10px] font-semibold text-muted">
                            {member.phoneType === "KEYPAD" ? "📞 Keypad" : "📱 Smart"}
                          </span>
                        </span>
                      </span>
                      <span className={hasVoted ? "font-semibold text-success" : "font-semibold text-warning"}>
                        {hasVoted ? "Voted ✓" : "Not voted"}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}

          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink">Extra / test phone (optional)</span>
            <input
              name="ivrPhone"
              type="tel"
              value={ivrPhone}
              onChange={(e) => setIvrPhone(e.target.value)}
              placeholder="+917019203143"
              className={inputClass}
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">IVR Call Purpose</span>
            <select
              value={ivrPurpose}
              onChange={(e) => {
                const next = e.target.value as "vote" | "sample_vote" | "units" | "sample_units";
                setIvrPurpose(next);
                if (next === "sample_units") {
                  const task = sampleTasks[0];
                  if (task) {
                    setIvrOrderId(task.orderId);
                    const targetPhones = sampleTasks
                      .filter((st) => st.orderId === task.orderId)
                      .map((st) => members.find((m) => m.id === st.memberId)?.phone)
                      .filter((p): p is string => Boolean(p));
                    if (targetPhones.length > 0) setSelectedIvrPhones(targetPhones);
                  }
                  setIvrPrompt(
                    task
                      ? `Namaste from SakhiSetu. Please say how many sample units you completed for ${task.orderTitle}.`
                      : "Namaste from SakhiSetu. Please say how many sample units you completed.",
                  );
                } else if (next === "sample_vote") {
                  const sv = sampleVotes[0];
                  const share = Math.max(0, Math.round((sv?.estimatedMemberPayPaise ?? 0) / 100));
                  if (sv) {
                    setIvrOrderId(sv.orderId);
                    const voted = new Set(sv.votedMemberIds);
                    setSelectedIvrPhones(
                      members.filter((m) => m.phone && !voted.has(m.id)).map((m) => m.phone),
                    );
                  }
                  setIvrPrompt(
                    sv
                      ? `${sv.question} You will earn about ${share} rupees for your share. Please say your option: Yes or No.`
                      : "Please say your option for Sample Approval: Yes or No.",
                  );
                } else if (next === "units") {
                  setIvrPrompt("Namaste from SakhiSetu. Please say the number of completed units.");
                } else {
                  const ord = selectedOrder ?? orders[0];
                  const share = Math.max(0, Math.round((ord?.estimatedMemberPayPaise ?? 0) / 100));
                  setIvrPrompt(
                    ord && share > 0
                      ? `Order ${ord.code}: ${ord.title}. You will earn about ${share} rupees for your share. Please say your option: Yes or No.`
                      : "Please say your option: Yes or No.",
                  );
                }
              }}
              className={inputClass}
            >
              <option value="vote">Vote on Order (Say YES or NO)</option>
              <option value="sample_vote">
                Vote on Sample Approval ({sampleVotes.length} open — Say YES or NO)
              </option>
              <option value="units">Collect Bulk Production Units (Say Completed Units)</option>
              <option value="sample_units">
                Collect Sample Update Units ({sampleTasks.length} active — Say Sample Units)
              </option>
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-bold text-ink">Language</span>
            <select
              name="ivrLocale"
              value={ivrLocale}
              onChange={(e) => setIvrLocale(e.target.value as "en" | "hi" | "kn")}
              className={inputClass}
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="kn">Kannada</option>
            </select>
          </label>
          <label className="block">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-ink">Voice prompt</span>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={ivrSpeech.toggle}
                  className={`rounded-[8px] border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    ivrSpeech.listening
                      ? "border-red-600 bg-red-600 text-white"
                      : "border-teal bg-surface-low text-teal hover:bg-teal hover:text-white"
                  }`}
                >
                  {ivrSpeech.listening ? "⏹ Stop Mic" : "🎙 Speak Prompt"}
                </button>
                <button
                  type="button"
                  onClick={() => void fixGrammar("ivr")}
                  disabled={proofreadingTarget === "ivr" || !ivrPrompt.trim()}
                  className="rounded-[8px] border border-teal bg-white px-2.5 py-1 text-xs font-semibold text-teal transition-colors hover:bg-surface-low disabled:opacity-60"
                >
                  {proofreadingTarget === "ivr" ? "Fixing..." : "✨ Fix Grammar"}
                </button>
                <button
                  type="button"
                  onClick={handleGenerateAiMessage}
                  disabled={drafting}
                  className="rounded-[8px] border border-teal bg-white px-2.5 py-1 text-xs font-semibold text-teal transition-colors hover:bg-surface-low disabled:opacity-60"
                >
                  {drafting ? "Drafting..." : "✨ Generate AI Message"}
                </button>
                {ivrPrompt.trim() ? (
                  <AudioButton text={ivrPrompt} locale={ivrLocale} label="Listen" />
                ) : null}
              </div>
            </div>
            {ivrSpeech.error ? (
              <p className="mb-1.5 rounded-[8px] border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900">
                {ivrSpeech.error}
              </p>
            ) : null}
            <textarea
              name="ivrPrompt"
              required
              rows={3}
              value={ivrPrompt}
              onChange={(e) => setIvrPrompt(e.target.value)}
              placeholder="Press 1 to confirm, Press 2 to cancel"
              className={inputClass}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              data-sakhi-id="ivr-call-btn"
              disabled={ivrStatus.kind === "sending"}
              className="min-h-[44px] flex-1 rounded-[8px] border border-ink bg-ink px-4 font-semibold text-white transition-colors duration-[120ms] hover:bg-ink/90 disabled:opacity-60"
            >
              {ivrStatus.kind === "sending" ? "Calling..." : "Start IVR Call"}
            </button>
            {ivrPurpose === "units" || ivrPurpose === "sample_units" ? (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={ivrUnitsInput}
                  onChange={(e) => setIvrUnitsInput(e.target.value)}
                  aria-label="Completed units"
                  className={`${inputClass} w-24`}
                />
                <button
                  type="button"
                  onClick={() => void handleSimulateIvrUnits()}
                  disabled={simLoading}
                  className="min-h-[44px] rounded-[8px] border border-teal bg-white px-3 text-xs font-semibold text-teal hover:bg-surface-low disabled:opacity-60"
                >
                  {simLoading
                    ? "Recording..."
                    : ivrPurpose === "sample_units"
                      ? "Simulate Sample Units → Order"
                      : "Simulate Units → Member List"}
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleSimulateIvr("1")}
                  disabled={simLoading}
                  className="min-h-[44px] rounded-[8px] border border-success bg-white px-3 text-xs font-semibold text-success hover:bg-surface-low disabled:opacity-60"
                >
                  {simLoading ? "Simulating..." : "Simulate Say YES"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSimulateIvr("2")}
                  disabled={simLoading}
                  className="min-h-[44px] rounded-[8px] border border-danger bg-white px-3 text-xs font-semibold text-danger hover:bg-surface-low disabled:opacity-60"
                >
                  {simLoading ? "Simulating..." : "Simulate Say NO"}
                </button>
              </>
            )}
          </div>
          {ivrStatus.text ? (
            <p
              className={`text-sm font-medium ${
                ivrStatus.kind === "err" ? "text-red-700" : "text-teal"
              }`}
            >
              {ivrStatus.text}
            </p>
          ) : null}

          <div className="rounded-[8px] border border-line bg-surface-low p-2.5 text-xs">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="font-bold text-ink">Call Status per Recipient</span>
              <button
                type="button"
                onClick={() => void refreshIvrStatuses()}
                className="font-semibold text-teal underline"
              >
                Refresh
              </button>
            </div>
            {ivrCallLogs.length === 0 ? (
              <p className="text-muted">No recent IVR calls in this session.</p>
            ) : (
              <ul className="space-y-1">
                {ivrCallLogs.slice(0, 6).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1">
                    <span className="font-mono">{item.phone}</span>
                    <span className={item.stage === "Failed" ? "font-semibold text-red-700" : "font-semibold text-teal"}>
                      {item.stage}
                      {item.digit ? ` (key ${item.digit})` : ""}
                      {item.reason ? `: ${item.reason}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {simSteps.length > 0 ? (
            <div className="space-y-2 rounded-[8px] border border-line bg-surface-low p-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">Simulated IVR XML Steps</span>
                <button
                  type="button"
                  onClick={() => setSimSteps([])}
                  className="font-semibold text-muted underline"
                >
                  Close
                </button>
              </div>
              {simSteps.map((s) => (
                <div key={s.step} className="space-y-1">
                  <p className="font-semibold text-ink">{s.step}</p>
                  <pre className="overflow-x-auto rounded bg-white p-2 font-mono text-[11px] text-ink">
                    {s.xml}
                  </pre>
                </div>
              ))}
            </div>
          ) : null}
        </form>
      </Card>
    </div>
  );
}
