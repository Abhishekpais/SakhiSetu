import type { Locale } from "../i18n";
import type { Role } from "../types";

export type SakhiAction = "SEND_SAMPLE" | "OPEN_VOTE" | "CLOSE_VOTE" | "ALLOCATE" | "PAYOUT";

export type NavActionId =
  | "open_dashboard"
  | "open_orders"
  | "open_members"
  | "open_payouts"
  | "open_handoffs"
  | "open_disputes"
  | "open_esaras"
  | "open_messages"
  | "open_tasks"
  | "open_update"
  | "open_vote"
  | "open_pay"
  | "open_ledger"
  | "open_groups"
  | "open_new_order"
  | "open_documents"
  | "open_onboarding"
  | "open_policy"
  | "open_payments"
  | "open_resets"
  | "open_voice"
  | "open_integrations"
  | "open_audit";

/** Strip zero-width joiners/non-joiners so Kannada/Devanagari words match consistently. */
function normalizeText(text: string): string {
  return text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
}

/**
 * Detects the language of the user's input across all 12 supported Indian languages
 * (English, Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Gujarati, Malayalam,
 * Punjabi, Odia, Assamese) from Unicode script and common romanized tokens.
 */
export function detectInputLanguage(text: string, fallback: Locale = "en"): Locale {
  const clean = normalizeText(text);
  if (/[\u0B80-\u0BFF]/.test(clean)) return "ta";
  if (/[\u0C00-\u0C7F]/.test(clean)) return "te";
  if (/[\u0C80-\u0CFF]/.test(clean)) return "kn";
  if (/[\u0D00-\u0D7F]/.test(clean)) return "ml";
  if (/[\u0A80-\u0AFF]/.test(clean)) return "gu";
  if (/[\u0A00-\u0A7F]/.test(clean)) return "pa";
  if (/[\u0B00-\u0B7F]/.test(clean)) return "or";
  if (/[\u0980-\u09FF]/.test(clean)) {
    if (/[ৰৱ]/.test(clean) || fallback === "as") return "as";
    return "bn";
  }
  if (/[\u0900-\u097F]/.test(clean)) {
    if (/माझ|दाखवा|सांगा|उघडा|कामे|पेमेंट/.test(clean) || fallback === "mr") return "mr";
    return "hi";
  }
  if (/\b(kholo|khol|dikhao|dikha|chalo|jao|batao|samjhao|mera|meri|mere|khata|sadasya|kaam|paisa|kya|kaise|kab|kyun|kyu|kitna)\b/i.test(clean)) {
    return "hi";
  }
  if (/\b(torisu|torisi|torsu|torsi|tere|hogu|hogi|nanna|kelasa|hana|duddu|sadasya|mata|yenu|hege|yavaga|kalsu|kalisu|maadu|madu|eshtu|yaru|ellaru|bandide|ideya|houdu|beda)\b/i.test(clean)) {
    return "kn";
  }
  if (/\b(kaatu|kaattu|thira|enakku|velai|panam|ennoda)\b/i.test(clean)) return "ta";
  if (/\b(chupinchu|teruvu|naa|pani|dabbulu|ela)\b/i.test(clean)) return "te";
  if (/\b(dakhva|ughda|majha|kaam|kasa)\b/i.test(clean)) return "mr";
  if (/\b(dekhao|kholo|amar|kaaj|taka)\b/i.test(clean)) return "bn";
  return fallback;
}

/**
 * Very small, deterministic intent reader. It never guesses an amount or a
 * record: it only finds an order code and one of four verbs the agent may run.
 * Anything else is a question, answered from the facts.
 */
export function extractOrderCode(text: string): string | null {
  const explicit = text.match(/\bord[\s-]?([a-z0-9]*\d[a-z0-9]*)\b/i);
  if (explicit?.[1]) return `ORD-${explicit[1].toUpperCase()}`;
  const digits = text.match(/\b(\d{4})\b/);
  if (digits?.[1]) return `ORD-${digits[1]}`;
  return null;
}

export function parseAction(text: string): SakhiAction | null {
  const q = normalizeText(text).toLowerCase();

  // Sending the sample batch comes before any vote: the buyer reviews it first.
  if (/\b(?:send|dispatch|ship|kalsu|kalisu)\b[^.?!]*\b(?:sample|batch)\b|सैंपल|ಮಾದರಿ/.test(q)) return "SEND_SAMPLE";

  // Money first: "pay", "payout", "release the money", भुगतान, ಪಾವತಿ
  if (/\b(pay|payout|release|transfer|pavati)\b|भुगतान|पैसा|ಪಾವತಿ|ಹಣ/.test(q)) return "PAYOUT";

  // Closing before opening. The verb is enough here because the caller only
  // executes it when closing is the step that is actually due.
  if (/\b(close|tally|mugisu|bandh)\b|बंद|ಮುಚ್ಚ/.test(q)) return "CLOSE_VOTE";
  if (/\b(open|start|begin|shuru)\b|खोल|शुरू|ತೆರೆ|ಪ್ರಾರಂಭ/.test(q)) return "OPEN_VOTE";

  // Splitting work evenly across the group.
  if (/\b(allocate|allot|split|assign|distribute|hanchu)\b|बाँट|बांट|ಹಂಚ/.test(q)) return "ALLOCATE";

  return null;
}

export type NavTarget = { actionId: NavActionId; labelKey: string; path: string };

type TabSpec = NavTarget & { match: RegExp };

const LEADER_TABS: TabSpec[] = [
  {
    actionId: "open_payouts",
    labelKey: "nav.leader.payouts",
    path: "/leader/payouts",
    match: /payout|payment|pay|salary|भुगतान|पैसा|पेआउट|पगार|paisa|bhugtan|ಪಾವತಿ|ಹಣ|ಸಂಬಳ|hana|pavati/i,
  },
  {
    actionId: "open_handoffs",
    labelKey: "nav.leader.handoffs",
    path: "/leader/handoffs",
    match: /handoff|hand-off|share|हैंडऑफ|हैंडऑफ़|मदद|ಹಸ್ತಾಂತರ|ಸಹಾಯ/i,
  },
  {
    actionId: "open_disputes",
    labelKey: "nav.leader.disputes",
    path: "/leader/disputes",
    match: /dispute|complaint|शिकायत|विवाद|shikayat|vivad|ದೂರು|ವಿವಾದ|duru/i,
  },
  {
    actionId: "open_members",
    labelKey: "nav.leader.members",
    path: "/leader/members",
    match: /member|team|सदस्य|मेंबर|टीम|sadasya|ಸದಸ್ಯ|ತಂಡ/i,
  },
  {
    actionId: "open_esaras",
    labelKey: "nav.leader.esaras",
    path: "/leader/esaras",
    match: /esaras|e-saras|ondc|ई-सरस|ईसरस|सरस|ಇ-ಸರಸ್|ಸರಸ್/i,
  },
  {
    actionId: "open_messages",
    labelKey: "nav.leader.messages",
    path: "/leader/messages",
    match: /message\s*portal|msg\s*portal|sms\s*portal|message|sms|ivr|call|संदेश|मैसेज|कॉल|ಸಂದೇಶ|ಮೆಸೇಜ್|ಕರೆ|செய்தி|సందేశ|বার্তা|સંદેશ|സന്ദേശ|ਸੁਨੇਹ|ସନ୍ଦେଶ|বাৰ্তা/i,
  },
  {
    actionId: "open_update",
    labelKey: "nav.member.update",
    path: "/leader/update",
    match: /update\s*units?|units?\s*update|ಯೂನಿಟ್|यूनिट/i,
  },
  {
    actionId: "open_new_order",
    labelKey: "nav.buyer.new",
    path: "/leader/new",
    match: /new\s*order|create\s*order|post\s*order|ಹೊಸ\s*ಆರ್ಡರ್|नया\s*ऑर्डर/i,
  },
  {
    actionId: "open_orders",
    labelKey: "nav.leader.orders",
    path: "/leader/orders",
    match: /order|ऑर्डर|आर्डर|ಆರ್ಡರ್|ஆர்டர்|ఆర్డర్|ऑर्डर|অর্ডার|ઓર્ડર|ഓർഡർ|ਆਰਡਰ|ଅର୍ଡର|অৰ্ডাৰ/i,
  },
  {
    actionId: "open_dashboard",
    labelKey: "nav.leader.dashboard",
    path: "/leader",
    match: /dashboard|home|overview|डैशबोर्ड|होम|मुख्य|ಮುಖಪುಟ|ಡ್ಯಾಶ್ಬೋರ್ಡ್|ಡ್ಯಾಶ್\s*ಬೋರ್ಡ್|mukhyaputa|முகப்பு|హోమ్|मुख्यपृष्ठ|হোম|હોમ|ഹോം|ਹੋਮ|ହୋମ୍|হোম/i,
  },
];

const MEMBER_TABS: TabSpec[] = [
  {
    actionId: "open_pay",
    labelKey: "nav.member.pay",
    path: "/member/pay",
    match: /pay|payment|salary|slip|पैसा|भुगतान|सैलरी|पगार|स्लिप|paisa|pagar|ಪಾವತಿ|ಹಣ|ಸಂಬಳ|hana|pavati/i,
  },
  {
    actionId: "open_vote",
    labelKey: "nav.member.vote",
    path: "/member/vote",
    match: /vote|poll|मत|वोट|ಮತ|ವೋಟ್|mata|வாக்க|ఓటు|मतदान|ভোট|મતદાન|വോട്ട്|ਵੋਟ|ଭୋଟ୍|ভোট/i,
  },
  {
    actionId: "open_update",
    labelKey: "nav.member.update",
    path: "/member/update",
    match: /update|finished|units|इकाई|इकाइयाँ|अपडेट|ಯೂನಿಟ್|ಘಟಕ|ಅಪ್ಡೇಟ್|புதுப்பி|అప్‌డేట్|अपडेट|আপডেট|અપડેટ|അപ്ഡേറ്റ്|ਅਪਡੇਟ|ଅପଡେଟ୍|আপডেট/i,
  },
  {
    actionId: "open_handoffs",
    labelKey: "nav.member.handoff",
    path: "/member/handoff",
    match: /handoff|hand-off|help|हैंडऑफ|मदद|सहायता|ಹಸ್ತಾಂತರ|ಸಹಾಯ/i,
  },
  {
    actionId: "open_ledger",
    labelKey: "nav.member.ledger",
    path: "/member/ledger",
    match: /ledger|book|account|खाता|लेजर|खता|khata|ಲೆಡ್ಜರ್|ಖಾತೆ|khate/i,
  },
  {
    actionId: "open_tasks",
    labelKey: "nav.member.tasks",
    path: "/member/tasks",
    match: /task|work|काम|कार्य|kaam|ಕೆಲಸ|ಕೆಲಸಗಳು|kelasa|வேலை|పని|काम|কাজ|કામ|ജോലി|ਕੰਮ|କାମ|কাম/i,
  },
  {
    actionId: "open_dashboard",
    labelKey: "nav.member.today",
    path: "/member",
    match: /dashboard|today|home|डैशबोर्ड|आज|होम|ಮುಖಪುಟ|ಇಂದು|ಡ್ಯಾಶ್ಬೋರ್ಡ್|ಡ್ಯಾಶ್\s*ಬೋರ್ಡ್|aaj|indu/i,
  },
];

const BUYER_TABS: TabSpec[] = [
  {
    actionId: "open_new_order",
    labelKey: "nav.buyer.new",
    path: "/buyer/new",
    match: /new order|create order|नया ऑर्डर|नया|ಹೊಸ ಆರ್ಡರ್|ಹೊಸ|hosa order/i,
  },
  {
    actionId: "open_documents",
    labelKey: "nav.buyer.documents",
    path: "/buyer/documents",
    match: /document|invoice|bill|बिल|दस्तावेज़|कागज|ದಾಖಲೆ|ಬಿಲ್/i,
  },
  {
    actionId: "open_disputes",
    labelKey: "nav.buyer.disputes",
    path: "/buyer/disputes",
    match: /dispute|complaint|शिकायत|विवाद|ದೂರು|ವಿವಾದ/i,
  },
  {
    actionId: "open_groups",
    labelKey: "nav.buyer.groups",
    path: "/buyer/groups",
    match: /group|shg|समूह|ग्रुप|ಗುಂಪು|ಸಂಘ/i,
  },
  {
    actionId: "open_esaras",
    labelKey: "nav.buyer.esaras",
    path: "/buyer/esaras",
    match: /esaras|e-saras|ondc|catalog|ई-सरस|ईसरस|सरस|ಇ-ಸರಸ್|ಸರಸ್/i,
  },
  {
    actionId: "open_orders",
    labelKey: "nav.buyer.orders",
    path: "/buyer/orders",
    match: /order|ऑर्डर|आर्डर|ಆರ್ಡರ್/i,
  },
  {
    actionId: "open_dashboard",
    labelKey: "nav.buyer.dashboard",
    path: "/buyer",
    match: /dashboard|home|overview|डैशबोर्ड|होम|मुख्य|ಮುಖಪುಟ|ಡ್ಯಾಶ್ಬೋರ್ಡ್|ಡ್ಯಾಶ್\s*ಬೋರ್ಡ್|mukhyaputa/i,
  },
];

const OPS_TABS: TabSpec[] = [
  {
    actionId: "open_onboarding",
    labelKey: "nav.ops.onboarding",
    path: "/ops/onboarding",
    match: /onboard|new group|shg|समूह|नया समूह/i,
  },
  {
    actionId: "open_policy",
    labelKey: "nav.ops.policy",
    path: "/ops/policy",
    match: /policy|rule|quorum|नियम/i,
  },
  {
    actionId: "open_payments",
    labelKey: "nav.ops.payments",
    path: "/ops/payments",
    match: /payment|payout|bank|पैसा|भुगतान/i,
  },
  {
    actionId: "open_disputes",
    labelKey: "nav.ops.disputes",
    path: "/ops/disputes",
    match: /dispute|complaint|विवाद|शिकायत/i,
  },
  {
    actionId: "open_resets",
    labelKey: "nav.ops.resets",
    path: "/ops/resets",
    match: /reset|pin|unlock|पिन/i,
  },
  {
    actionId: "open_voice",
    labelKey: "nav.ops.voice",
    path: "/ops/voice",
    match: /voice|ivr|call|कॉल|आवाज़/i,
  },
  {
    actionId: "open_integrations",
    labelKey: "nav.ops.integrations",
    path: "/ops/integrations",
    match: /integration|razorpay|sms|twilio|sarvam/i,
  },
  {
    actionId: "open_audit",
    labelKey: "nav.ops.audit",
    path: "/ops/audit",
    match: /audit|log|report|ऑडिट/i,
  },
  {
    actionId: "open_dashboard",
    labelKey: "nav.ops.dashboard",
    path: "/ops",
    match: /dashboard|home|overview|ops|डैशबोर्ड|होम/i,
  },
];

const NAV_VERB =
  /\b(open|go to|go|show|switch|take me to|view|navigate|portal|page|screen|kholo|khol|kholiye|dikhao|dikha|dikhaiye|chalo|jao|le chalo|torisu|torisi|torsu|torsi|tere|tereyiri|hogu|hogi|nodu|nodisu|kaatu|kaattu|thira|chupinchu|teruvu|dakhva|ughda|dekhao)\b|खोल|दिखा|ले चलो|जाओ|चलो|उघडा|दाखवा|ತೆರೆ|ತೋರಿಸ|ಹೋಗ|ನೋಡು|திற|காட்டு|తెరువ|చూపించు|খোলো|দেখাও|ખોલો|બતાવો|തുറക്കൂ|കാണിക്കൂ|ਖੋਲ੍ਹੋ|ਦਿਖਾਓ|ଖୋଲ|ଦେଖାଅ|খোলক|দেখুৱাওক/i;

export type NavResolution =
  | { status: "ok"; target: NavTarget }
  | { status: "forbidden"; labelKey: string; actionId: NavActionId }
  | { status: "unclear" };

/** Navigation is portal-scoped: a member can never be sent to a leader screen. */
export function parseNavigation(text: string, role: Role = "LEADER"): NavTarget | null {
  const res = parseNavigationWithRoleCheck(text, role);
  return res?.status === "ok" ? res.target : null;
}

/**
 * Language-independent intent resolver with role enforcement and unclear-intent detection.
 */
export function parseNavigationWithRoleCheck(
  text: string,
  role: Role = "LEADER",
): NavResolution | null {
  const clean = normalizeText(text);
  if (!NAV_VERB.test(clean)) return null;

  if (role !== "LEADER" && /\b(leader|team leader)\b|अध्यक्ष|लीडर|ನಾಯಕಿ/i.test(clean)) {
    return { status: "forbidden", labelKey: "nav.leader.dashboard", actionId: "open_dashboard" };
  }
  if (role !== "BUYER" && /\b(buyer)\b|खरीदार|ಖರೀದಿದಾರ/i.test(clean)) {
    return { status: "forbidden", labelKey: "nav.buyer.dashboard", actionId: "open_dashboard" };
  }

  const roleTabs =
    role === "MEMBER"
      ? MEMBER_TABS
      : role === "BUYER"
        ? BUYER_TABS
        : role === "OPS"
          ? OPS_TABS
          : LEADER_TABS;
  const matched = roleTabs.find((item) => item.match.test(clean));
  if (matched) {
    return {
      status: "ok",
      target: { actionId: matched.actionId, labelKey: matched.labelKey, path: matched.path },
    };
  }

  // Check if the user asked for a feature that belongs to another portal.
  const otherTabs = [...LEADER_TABS, ...BUYER_TABS, ...MEMBER_TABS];
  const crossPortal = otherTabs.find((item) => item.match.test(clean));
  if (crossPortal) {
    return {
      status: "forbidden",
      labelKey: crossPortal.labelKey,
      actionId: crossPortal.actionId,
    };
  }

  return { status: "unclear" };
}

/**
 * "When will I get paid?" must never be read as the command "pay". A question is
 * always answered with words, even when it contains a verb the agent could run.
 */
export function isQuestion(text: string): boolean {
  const q = normalizeText(text);
  if (!q) return false;
  if (q.includes("?")) return true;
  return /^(?:what|why|how|when|where|who|which|whose|should|shall|can|could|would|will|is|are|was|were|do|does|did|explain|tell|show|kya|kaise|kaun|kab|kyun|kyu|kitna|kitni|kahan|batao|samjhao|क्या|कैसे|कौन|कब|क्यों|कितना|कितनी|कहाँ|बताओ|समझाओ|काय|कसे|कोण|केव्हा|किती|सांगा|ಏನು|ಹೇಗೆ|ಯಾರು|ಯಾವಾಗ|ಏಕೆ|ಎಷ್ಟು|ಎಲ್ಲಿ|ಹೇಳಿ|என்ன|எப்படி|யார்|எப்போது|எவ்வளவு|சொல்லு|ఏమిటి|ఎలా|ఎవరు|ఎప్పుడు|ఎంత|చెప్పు|কি|কিভাবে|কে|কখন|কত|বলো|શું|કેવી રીતે|કોણ|ક્યારે|કેટલું|કહો|എന്ത്|എങ്ങനെ|ആര്|എപ്പോൾ|എത്ര|പറയൂ|ਕੀ|ਕਿਵੇਂ|ਕੌਣ|ਕਦੋਂ|ਕਿੰਨਾ|ਦੱਸੋ|କଣ|କିପରି|କିଏ|କେବେ|କେତେ|କୁହ|কি|কেনেকৈ|কোন|কেতিয়া|কিমান|কওক)\b/i.test(
    q,
  );
}

/** True when the user asks if any new order has arrived (to open & highlight it). */
export function isCheckNewOrderQuery(text: string): boolean {
  const q = normalizeText(text).toLowerCase();
  return (
    /(?:any|new|latest|recent|check|did|has|show)\s+(?:a\s+)?(?:new\s+|recent\s+)?orders?/.test(q) ||
    /orders?\s+(?:has\s+)?(?:come|came|arrived|received|bandide|bandideya|ideya)/.test(q) ||
    /\b(?:hosa|recent)\s+order\b|\border\s+(?:bandide|bandideya|torsu|torisu)\b/.test(q) ||
    /(?:कोई|नया)\s*ऑर्डर|ऑर्डर\s*आया|नवीन\s*ऑर्डर/.test(q) ||
    /ಹೊಸ\s*ಆರ್ಡರ್|ಆರ್ಡರ್\s*ಬಂದಿದೆ/.test(q) ||
    /புதிய\s*ஆர்டர்|கொத்த\s*ஆர்டர்|కొత్త\s*ఆర్డర్|নতুন\s*অর্ডার|નવો\s*ઓર્ડર|പുതിയ\s*ഓർഡർ|ਨਵਾਂ\s*ਆਰਡਰ|ନୂଆ\s*ଅର୍ଡର|নতুন\s*অৰ্ডাৰ/.test(
      q,
    ) ||
    /\b(?:koi|naya)\s+order|order\s+aaya\b/i.test(q)
  );
}

/** Parses "transfer 5 units to Prajwal" / "give 3 pieces to Vikas" / "Prajwal ko 5 unit bhejo" / "Prajwal ge 5 unit kodi". */
export function parseTransferIntent(text: string): { units: number; targetName: string } | null {
  const q = normalizeText(text);
  const enMatch = q.match(
    /\b(?:transfer|handoff|hand\s*off|give|send|shift|pass|kodi|kalsu)\s+(\d+)\s*(?:units?|pieces?|pcs?|packs?|items?)?\s+(?:to|for|ge|ko)\s+([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})/i,
  );
  if (enMatch?.[1] && enMatch?.[2]) {
    const units = Number(enMatch[1]);
    if (Number.isInteger(units) && units > 0) {
      return { units, targetName: enMatch[2].trim() };
    }
  }
  const hiKnMatch = q.match(
    /([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})\s+(?:ko|ge|ಗೆ|को)\s+(\d+)\s*(?:units?|pieces?|pcs?|यूनिट|ಯೂನಿಟ್)?/i,
  );
  if (hiKnMatch?.[1] && hiKnMatch?.[2]) {
    const units = Number(hiKnMatch[2]);
    if (Number.isInteger(units) && units > 0) {
      return { units, targetName: hiKnMatch[1].trim() };
    }
  }
  return null;
}

/** Parses "vote yes" / "vote no" / "haan vote" / "houdu vote". */
export function parseVoteIntent(text: string): "YES" | "NO" | null {
  const q = normalizeText(text).toLowerCase();
  if (
    /\b(?:vote|cast)\s+yes\b|\byes\s+vote\b|\b(?:houdu|hudu|haan)\s*vote\b|\bvote\s+(?:houdu|hudu|haan)\b|हाँ\s*वोट|होय\s*मतदान|ಹೌದು\s*ಮತ|ஆம்\s*வாக்க|అవును\s*ఓటు|হ্যাঁ\s*ভোট|હા\s*મત|അതെ\s*വോട്ട്|ਹਾਂ\s*ਵੋਟ|ହଁ\s*ଭୋଟ୍|হয়\s*ভোট/.test(
      q,
    )
  ) {
    return "YES";
  }
  if (
    /\b(?:vote|cast)\s+no\b|\bno\s+vote\b|\b(?:beda|illa|nahi)\s*vote\b|\bvote\s+(?:beda|illa|nahi)\b|नहीं\s*वोट|नाही\s*मतदान|ಇಲ್ಲ\s*ಮತ|இல்லை\s*வாக்க|కాదు\s*ఓటు|না\s*ভোট|ના\s*મત|ഇല്ല\s*വോട്ട്|ਨਹੀਂ\s*ਵੋਟ|ନା\s*ଭୋଟ୍|নহয়\s*ভোট/.test(
      q,
    )
  ) {
    return "NO";
  }
  return null;
}

/** Parses "log 3 units" / "completed 4 units" / "update my work units by 5" / "3 unit mugiside". */
export function parseLogUnitsIntent(text: string): number | null {
  const q = normalizeText(text).toLowerCase();
  const m =
    q.match(
      /\b(?:log|completed?|done|finished|made|did|add|update|mugiside|maadide|madide)\s+(?:my\s+)?(?:work\s+)?(?:units?\s+(?:by|to)\s+)?(\d+)\s*(?:units?|pieces?|pcs?|packs?)?\b/,
    ) ??
    q.match(/\b(\d+)\s*(?:units?|pieces?|pcs?|packs?)\s+(?:done|completed?|finished|update|mugiside|maadide|madide)\b/) ??
    q.match(
      /(\d+)\s*(?:यूनिट|इकाई|युनिट|ಯೂನಿಟ್|யூனிட்|యూనిట్|ইউনিট|યુનિટ|യൂണിറ്റ്|ਯੂਨਿਟ|ୟୁନିଟ୍|ইউনিট)\s*(?:पूरे|हुए|अपडेट|केले|ಮಾಡಿದೆ|ಮುಗಿಸಿದೆ|முடித்தேன்|పూర్తి|শেষ|પૂર્ણ|പൂർത്തി|ਪੂਰੇ|ସମ୍ପୂର୍ଣ୍ଣ|সম্পূৰ্ণ)?/,
    );
  if (!m?.[1]) return null;
  const units = Number(m[1]);
  return Number.isInteger(units) && units > 0 ? units : null;
}

/** True when user asks whether their work is pending or how many units remain. */
export function isPendingWorkQuery(text: string): boolean {
  const q = normalizeText(text).toLowerCase();
  return (
    /\b(?:pending|remaining|left|incomplete|baki|baaki)\b.*\b(?:work|task|unit|order|kelasa)s?\b/.test(q) ||
    /\b(?:work|task|unit|kelasa)s?\b.*\b(?:pending|remaining|left|due|baki|baaki|ideya|yenu)\b/.test(q) ||
    /\b(?:is|show|check|what|yenu)\b.*\b(?:my\s+|nanna\s+)?(?:work|working|kelasa)\b/.test(q) ||
    /मेरा\s*काम\s*(?:बाकी|पेंडिंग)|कितना\s*काम\s*बाकी|माझे\s*काम\s*बाकी|ನನ್ನ\s*ಕೆಲಸ\s*ಬಾಕಿ|ನಿಮ್ಮ\s*ಕೆಲಸ|நிலுவை\s*வேலை|బకాయి\s*పని|বাকি\s*কাজ|બાકી\s*કામ|ബാക്കി\s*ജോലി|ਬਾਕੀ\s*ਕੰਮ|ବାକି\s*କାମ|বাকী\s*কাম/.test(
      q,
    )
  );
}

/** True when user asks who has not voted yet. */
export function isWhoNotVotedQuery(text: string): boolean {
  const q = normalizeText(text).toLowerCase();
  return (
    /\b(?:who|which\s+members?|yaru|yar)\b.*\b(?:not|haven'?t|hasn'?t|didn'?t|madilla|hakilla)\s*vot(?:ed|e)?\b/.test(q) ||
    /\b(?:yaru|yar)\s+vote\s+(?:madilla|hakilla)\b/.test(q) ||
    /\bnon[-\s]?voters?\b/.test(q) ||
    /किसने\s*वोट\s*नहीं|कौन\s*वोट\s*नहीं|कोणी\s*मतदान\s*केले\s*नाही|ಯಾರು\s*ಮತ\s*ಹಾಕಿಲ್ಲ|யார்\s*வாக்களிக்கவில்லை|ఎవరు\s*ఓటు\s*వేయలేదు|কে\s*ভোট\s*দেয়নি|કોણે\s*મત\s*નથી\s*આપ્યો|ആരാണ്\s*വോട്ട്\s*ചെയ്യാത്തത്|ਕਿਸ\s*ਨੇ\s*ਵੋਟ\s*ਨਹੀਂ\s*ਪਾਈ|କିଏ\s*ଭୋଟ୍\s*ଦେଇନାହାନ୍ତି|কোনে\s*ভোট\s*দিয়া\s*নাই/.test(
      q,
    )
  );
}

/** True when user asks about their earnings / pay / money / balance. */
export function isEarningsQuery(text: string): boolean {
  const q = normalizeText(text).toLowerCase();
  return (
    /\b(?:how\s+much|eshtu|kitna|what\s+is)\b.*\b(?:earn|earned|earning|money|pay|payout|balance|salary|slip|hana|duddu|paisa|pavati)\b/.test(q) ||
    /\b(?:my|nanna|mera)\s+(?:earnings?|pay\s*slip|payout|money|hana|duddu|paisa)\b/.test(q) ||
    /ನನ್ನ\s*(?:ಹಣ|ದುಡ್ಡು|ಪಾವತಿ|ಸಂಬಳ)|ಎಷ್ಟು\s*(?:ಹಣ|ದುಡ್ಡು)|मेरा\s*पैसा|कितना\s*पैसा/.test(q)
  );
}

/** True when user wants to dismiss an active highlight spotlight. */
export function isClearHighlightIntent(text: string): boolean {
  const q = normalizeText(text).toLowerCase();
  return (
    /^(?:clear|dismiss|hide|remove|tegi|tege)\b/.test(q) ||
    /\b(?:clear|remove|hide|tegi)\s+(?:the\s+)?(?:highlight|spotlight)\b/.test(q) ||
    /हाइलाइट\s*हटाओ|ಹೈಲೈಟ್\s*ತೆಗೆ|நீக்கு|தொகுப்பு\s*நீக்கு|క్లియర్|হাইলাইট\s*সরাও|દૂર\s*કરો|നീക്കം\s*ചെയ്യൂ|ਹਟਾਓ|ହଟାନ୍ତୁ|আঁতৰাওক/.test(
      q,
    )
  );
}

export type SendMessageIntent = {
  target: "NON_VOTERS" | "ALL_MEMBERS" | "NAMED";
  recipientName?: string;
  body?: string;
};

/**
 * Parses commands like:
 * - "send sms" / "send a message to non-voters" / "remind everyone who hasn't voted"
 * - "send message to all members: meeting at 5pm"
 * - "send sms to Vikas: please complete 5 units"
 * - "Prajwal ge sms kalsu" / "ellaru ge message kalisu" / "sms bhejo"
 */
export function parseSendMessageIntent(text: string): SendMessageIntent | null {
  const clean = normalizeText(text);
  const q = clean.toLowerCase();
  // Don't hijack "where is send sms" / "highlight sms button" / "open the message portal"
  if (/\b(?:where\s+is|highlight|spotlight|open|portal|page|screen)\b|ಎಲ್ಲಿದೆ|कहाँ\s*है/.test(q)) {
    return null;
  }
  const isMsgCmd =
    /\b(?:send|write|compose|text)\s+(?:a\s+|an\s+)?(?:message|sms|reminder|msg)\b/.test(q) ||
    /\b(?:sms|msg|message)\s+(?:kalsu|kalisu|kalisi|bhejo|maadu|madu|pathao)\b/.test(q) ||
    /\b(?:kalsu|kalisu|bhejo)\s+(?:sms|msg|message)\b/.test(q) ||
    /\b(?:sms|msg)\s+(?:to|ge|ko)?\s*[a-z]{2,}\b/.test(q) ||
    /^(?:send\s+)?(?:sms|msg|message)$/i.test(q) ||
    /\bremind\b/.test(q) ||
    /\bmessage\s+(?:all|everyone|non[-\s]?voters|[a-z]{2,})\b/.test(q) ||
    /संदेश\s*भेज|मैसेज\s*भेज|याद\s*दिला|संदेश\s*पाठवा|ಸಂದೇಶ\s*ಕಳುಹಿಸಿ|ಮೆಸೇಜ್\s*ಕಳಿಸು|ಎಸ್ಎಂಎಸ್\s*ಕಳಿಸು|ಕಳಿಸು|செய்தி\s*அனுப்பு|సందేశం\s*పంపు|বার্তা\s*পাঠাও|સંદેશ\s*મોકલો|സന്ദേശം\s*അയക്കൂ|ਸੁਨੇਹਾ\s*ਭੇਜੋ|ସନ୍ଦେଶ\s*ପଠାନ୍ତୁ|বাৰ্তা\s*পঠিয়াওক/.test(
      q,
    );
  if (!isMsgCmd) return null;

  const colonIdx = clean.indexOf(":");
  const thatMatch = clean.match(/\b(?:saying|that)\s+(.+)$/i);
  const body =
    colonIdx !== -1 && clean.slice(colonIdx + 1).trim().length > 0
      ? clean.slice(colonIdx + 1).trim()
      : thatMatch?.[1]?.trim();

  if (/non[-\s]?voters?|hasn'?t\s+voted|haven'?t\s+voted|didn'?t\s+vote|vote\s+(?:madilla|hakilla)|नहीं\s*वोट|ಮತ\s*ಹಾಕಿಲ್ಲ/.test(q)) {
    return { target: "NON_VOTERS", body };
  }
  if (/\b(?:all\s+members|everyone|every\s+member|whole\s+group|all|ellaru|ellarigu)\b|सभी\s*सदस्य|सबको|ಎಲ್ಲರಿಗೂ/.test(q)) {
    return { target: "ALL_MEMBERS", body };
  }
  const namedGeKo = clean.match(/([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})\s+(?:ge|ko|ಗೆ|को)\s+(?:sms|msg|message|ಸಂದೇಶ|ಮೆಸೇಜ್)/i);
  if (namedGeKo?.[1] && !/^(?:members?|everyone|all|non|kalsu|kalisu|bhejo|send|maadu|madu|a|an|the|ellaru|ellarigu|portal|page|screen)$/i.test(namedGeKo[1])) {
    return { target: "NAMED", recipientName: namedGeKo[1].trim(), body };
  }
  const named = clean.match(/\b(?:to|remind|message|sms|msg)\s+([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})(?:\s*[:,-]|\s+saying|\s+that|\s+kalsu|\s+kalisu|\s+bhejo|$)/i);
  if (named?.[1] && !/^(?:members?|everyone|all|non|kalsu|kalisu|bhejo|send|maadu|madu|a|an|the|portal|page|screen)$/i.test(named[1])) {
    return { target: "NAMED", recipientName: named[1].trim(), body };
  }
  return { target: "ALL_MEMBERS", body };
}

/** True when user wants to open Buyer<->Leader order messages or the Leader message portal. */
export function isOrderMessagePortalQuery(text: string): "ORDER_CHAT" | "MESSAGE_PORTAL" | null {
  const q = normalizeText(text).toLowerCase();
  if (/\b(?:buyer|leader|order)\b.*\b(?:messages?|chat|msg)\b|\b(?:messages?|chat|msg)\b.*\b(?:buyer|leader)\b/.test(q)) {
    return "ORDER_CHAT";
  }
  if (/\b(?:open|go\s+to|show|view|take\s+me\s+to)\b.*\b(?:message|messages|sms|messaging)\s*(?:portal|page|screen|tab)?\b|\b(?:message|messages|sms|messaging)\s*portal\b|ಸಂದೇಶ\s*ಪೋರ್ಟಲ್|ಮೆಸ್ಸೇಜ್\s*ತೆರೆ|संदेश\s*पोर्टल/.test(q)) {
    return "MESSAGE_PORTAL";
  }
  return null;
}

export type IvrCallIntent = {
  target: "NON_VOTERS" | "ALL_MEMBERS" | "NAMED";
  recipientName?: string;
};

/** Parses "start ivr call" / "call non-voters" / "call Prajwal" / "Prajwal ge call maadu". */
export function parseIvrCallIntent(text: string): IvrCallIntent | null {
  const clean = normalizeText(text);
  const q = clean.toLowerCase();
  if (/\b(?:where\s+is|highlight|spotlight)\b|ಎಲ್ಲಿದೆ|कहाँ\s*है/.test(q)) {
    return null;
  }
  const isCallCmd =
    /\b(?:start|make|send|do|run|trigger|initiate)\s+(?:an?\s+)?(?:ivr|voice|phone)?\s*calls?\b/.test(q) ||
    /\b(?:ivr|call)\s+(?:maadu|madu|karo|kalsu)\b/.test(q) ||
    /\bcall\s+(?:non[-\s]?voters?|all\s+members?|everyone|[a-zA-Z]{2,})\b/.test(q) ||
    /ಕರೆ\s*ಮಾಡು|ಕಾಲ್\s*ಮಾಡು|कॉल\s*करो/.test(q);
  if (!isCallCmd) return null;

  if (/non[-\s]?voters?|hasn'?t\s+voted|haven'?t\s+voted|didn'?t\s+vote|vote\s+(?:madilla|hakilla)|ಮತ\s*ಹಾಕಿಲ್ಲ/.test(q)) {
    return { target: "NON_VOTERS" };
  }
  if (/\b(?:all\s+members|everyone|every\s+member|all|ellaru|ellarigu)\b|ಎಲ್ಲರಿಗೂ|सबको/.test(q)) {
    return { target: "ALL_MEMBERS" };
  }
  const namedGeKo = clean.match(/([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})\s+(?:ge|ko|ಗೆ|को)\s+(?:ivr\s*)?(?:call|ಕರೆ|ಕಾಲ್)/i);
  if (namedGeKo?.[1] && !/^(?:members?|everyone|all|non|maadu|madu|karo|ivr|voice|phone|the|a|ellaru|ellarigu)$/i.test(namedGeKo[1])) {
    return { target: "NAMED", recipientName: namedGeKo[1].trim() };
  }
  const named = clean.match(/\bcall\s+([a-zA-Z\u0900-\u097F\u0C80-\u0CFF]{2,})\b/i);
  if (named?.[1] && !/^(?:members?|everyone|all|non|maadu|madu|karo|ivr|voice|phone|the|a)$/i.test(named[1])) {
    return { target: "NAMED", recipientName: named[1].trim() };
  }
  return { target: "NON_VOTERS" };
}

export type HighlightMatch = {
  path: string;
  selector: string;
  label: string;
};

/** Maps "show me the vote button" / "highlight send sms" / "order torsu" to a route + DOM selector. */
export function parseHighlightTarget(text: string, role: Role = "LEADER"): HighlightMatch | null {
  const q = normalizeText(text).toLowerCase();
  const wantsHighlight =
    /\b(?:highlight|spotlight|point\s+to|where\s+is|show\s+me(?:\s+the|\s+where)?|find|locate|torsu|torisu|torsi|elli\s*ide|ellide)\b|कहाँ\s*है|दिखाओ|दाखवा|ಎಲ್ಲಿದೆ|ತೋರಿಸು|ತೋರಿಸಿ|ಹೈಲೈಟ್|எங்கே|ఎక్కడ|কোথায়|ક્યાં|എവിടെ|ਕਿੱਥੇ|କେଉଁଠି|ক'ত/.test(
      q,
    );
  if (!wantsHighlight) return null;

  if (role === "MEMBER") {
    if (/vote|yes|submit|वोट|ಮತ|ವೋಟ್|வாக்க|ఓటు|मतदान|ভোট|મતદાન|വോട്ട്|ਵੋਟ|ଭୋଟ୍|ভোট/.test(q)) {
      return { path: "/member/vote", selector: '[data-sakhi-id="vote-yes-btn"]', label: "Tap here to vote YES" };
    }
    if (/update|unit|work|pending|kelasa|काम|इकाई|ಕೆಲಸ|ಯೂನಿಟ್|வேலை|పని|কাজ|કામ|ജോലി|ਕੰਮ|କାମ|কাম/.test(q)) {
      return {
        path: "/member/update",
        selector: '[data-sakhi-id="member-update-form"]',
        label: "Update your completed work units here",
      };
    }
    if (/pay|slip|qr|savings|earning|money|hana|duddu|पैसा|ಪಾವತಿ|ಹಣ|ದುಡ್ಡು|பணம்|చెల్లింపు|पेमेंट|টাকা|ચુકવણી|പേയ്മെന്റ്|ਭੁਗਤਾਨ|ପେମେଣ୍ଟ|পৰিশোধ/.test(q)) {
      return { path: "/member/pay", selector: '[data-sakhi-id="member-pay-panel"]', label: "Pay slips & savings deposit" };
    }
    if (/handoff|transfer|share|help|ಸಹಾಯ|ಹಸ್ತಾಂತರ/.test(q)) {
      return { path: "/member/handoff", selector: '[data-sakhi-id="member-handoff-form"]', label: "Transfer or share work units here" };
    }
    if (/ledger|khata|khate|ಖಾತೆ|ಲೆಡ್ಜರ್/.test(q)) {
      return { path: "/member/ledger", selector: '[data-sakhi-id="member-ledger-panel"]', label: "Group ledger & balances" };
    }
    if (/recent|order|today|ಆರ್ಡರ್/.test(q)) {
      return { path: "/member", selector: '[data-sakhi-id="recent-order-tracker"]', label: "Your latest order status" };
    }
  }

  if (role === "LEADER") {
    if (/sms|message|msg|send\s+message|संदेश|ಸಂದೇಶ|ಮೆಸೇಜ್|செய்தி|సందేశ|বার্তা|સંદેશ|സന്ദേശ|ਸੁਨੇਹ|ସନ୍ଦେଶ|বাৰ্তা/.test(q)) {
      return { path: "/leader/messages", selector: '[data-sakhi-id="sms-send-btn"]', label: "Tap here to send SMS" };
    }
    if (/ivr|call|कॉल|ಕರೆ|ಕಾಲ್|அழை|కాల్|কল|કોલ|കോൾ|ਕਾਲ|କଲ୍|কল/.test(q)) {
      return { path: "/leader/messages", selector: '[data-sakhi-id="ivr-call-btn"]', label: "Start IVR voice calls here" };
    }
    if (/non[-\s]?voter|vote|poll|वोट|मतदान|ಮತ|ವೋಟ್|வாக்க|ఓటు|ভোট|મતદાન|വോട്ട്|ਵੋਟ|ଭୋଟ୍|ভোট/.test(q)) {
      return { path: "/leader/orders", selector: 'a[href^="/leader/orders/"]', label: "Open an order to manage voting & IVR calls" };
    }
    if (/payout|pay|money|hana|duddu|पैसा|पेमेंट|ಪಾವತಿ|ಹಣ|ದುಡ್ಡು|பணம்|చెల్లింపు|পেমেন্ট|ચુકવણી|പേയ്മെന്റ്|ਭੁਗਤਾਨ|ପେମେଣ୍ଟ|পৰিশোধ/.test(q)) {
      return { path: "/leader/payouts", selector: '[data-sakhi-id="leader-payouts-panel"]', label: "Manage SHG payouts here" };
    }
    if (/handoff|transfer|share|ಹಸ್ತಾಂತರ/.test(q)) {
      return { path: "/leader/handoffs", selector: '[data-sakhi-id="leader-handoffs-panel"]', label: "Review unit handoffs here" };
    }
    if (/member|team|ಸದಸ್ಯ/.test(q)) {
      return { path: "/leader/members", selector: '[data-sakhi-id="leader-members-list"]', label: "SHG members list" };
    }
    if (/recent/.test(q)) {
      return { path: "/leader", selector: '[data-sakhi-id="recent-order-tracker"]', label: "Latest group order tracker" };
    }
    if (/order|ಆರ್ಡರ್|ऑर्डर/.test(q)) {
      return { path: "/leader/orders", selector: 'a[href^="/leader/orders/"]', label: "Tap an order to view details & actions" };
    }
  }

  if (role === "BUYER") {
    if (/new\s+order|create\s+order|ಹೊಸ/.test(q)) {
      return { path: "/buyer/new", selector: 'form button[type="submit"]', label: "Submit your new bulk order here" };
    }
    if (/recent/.test(q)) {
      return { path: "/buyer", selector: '[data-sakhi-id="recent-order-tracker"]', label: "Your latest order status" };
    }
    if (/pay|order|status|ಆರ್ಡರ್/.test(q)) {
      return { path: "/buyer/orders", selector: 'a[href^="/buyer/orders/"]', label: "Open an order to approve or pay" };
    }
  }

  if (role === "OPS") {
    if (/voice|ivr/.test(q)) {
      return { path: "/ops/voice", selector: 'a[href="/ops/voice"]', label: "Voice & IVR logs" };
    }
    if (/payout|payment/.test(q)) {
      return { path: "/ops/payments", selector: 'a[href="/ops/payments"]', label: "Review pending payouts here" };
    }
  }

  return null;
}
