export type IvrXmlLocale = "en" | "hi" | "kn";

export const IVR_MAX_RETRIES = 2;

const VOICE_LANG: Record<IvrXmlLocale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  kn: "kn-IN",
};

const SCRIPT_COPY: Record<
  IvrXmlLocale,
  {
    greeting: string;
    options: string;
    confirmed: string;
    declined: string;
    invalid: string;
    goodbye: string;
  }
> = {
  en: {
    greeting: "Namaste from SakhiSetu.",
    options: "Please say your option: Yes or No.",
    confirmed: "Thank you, your vote is recorded as Yes. Goodbye.",
    declined: "Thank you, your vote is recorded as No. Goodbye.",
    invalid: "We did not hear a clear response.",
    goodbye: "No response received. Thank you, goodbye.",
  },
  hi: {
    greeting: "सखीसेतु की ओर से नमस्ते।",
    options: "कृपया अपना विकल्प बोलें: हाँ या नहीं।",
    confirmed: "धन्यवाद, आपका वोट हाँ के रूप में दर्ज हो गया है। नमस्ते।",
    declined: "धन्यवाद, आपका वोट नहीं के रूप में दर्ज हो गया है। नमस्ते।",
    invalid: "हमें आपका स्पष्ट उत्तर नहीं मिला।",
    goodbye: "कोई उत्तर नहीं मिला। धन्यवाद, नमस्ते।",
  },
  kn: {
    greeting: "ಸಖೀಸೇತುವಿನಿಂದ ನಮಸ್ಕಾರ.",
    options: "ದಯವಿಟ್ಟು ನಿಮ್ಮ ಆಯ್ಕೆಯನ್ನು ಹೇಳಿ: ಹೌದು ಅಥವಾ ಇಲ್ಲ.",
    confirmed: "ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ಮತ ಹೌದು ಎಂದು ದಾಖಲಾಗಿದೆ. ನಮಸ್ಕಾರ.",
    declined: "ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ಮತ ಇಲ್ಲ ಎಂದು ದಾಖಲಾಗಿದೆ. ನಮಸ್ಕಾರ.",
    invalid: "ನಿಮ್ಮ ಸ್ಪಷ್ಟ ಉತ್ತರ ಕೇಳಿಸಲಿಲ್ಲ.",
    goodbye: "ಯಾವುದೇ ಉತ್ತರ ಬಂದಿಲ್ಲ. ಧನ್ಯವಾದಗಳು, ನಮಸ್ಕಾರ.",
  },
};

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Ensures every IVR call follows: Greeting -> Message -> Options ("Press 1 for Yes, press 2 for No").
 */
export function buildOrderedIvrScript(messageText: string, locale: IvrXmlLocale, mode: "vote" | "units" = "vote"): string {
  const copy = SCRIPT_COPY[locale];
  const clean = messageText.trim();
  const isUnitsPrompt = mode === "units" || /units?\s+(?:you\s+)?(?:completed|made)|enter\s+the\s+number\s+of\s+units/i.test(clean);
  const hasOptions = isUnitsPrompt || /(?:say your option|विकल्प बोलें|ಆಯ್ಕೆಯನ್ನು ಹೇಳಿ|press\s*1|1\s*दबा|1\s*ಒತ್ತಿ)/i.test(clean);
  const body = clean || copy.options;
  return hasOptions ? `${copy.greeting} ${body}` : `${copy.greeting} ${body} ${copy.options}`;
}

export function buildPromptGatherXml(input: {
  actionUrl: string;
  message: string;
  locale: IvrXmlLocale;
  mode?: "vote" | "units";
  audioUrl?: string | null;
  retryCount?: number;
  timeoutFallbackUrl?: string;
}): string {
  const lang = VOICE_LANG[input.locale];
  const retry = input.retryCount ?? 0;
  const mode = input.mode ?? "vote";
  const fullScript = buildOrderedIvrScript(input.message, input.locale, mode);
  const prefix = retry > 0 ? `${SCRIPT_COPY[input.locale].invalid} ` : "";
  const spoken = escapeXml(`${prefix}${fullScript}`);
  const action = escapeXml(input.actionUrl);

  const mediaNode = input.audioUrl
    ? `<Play>${escapeXml(input.audioUrl)}</Play>`
    : `<Say language="${lang}">${spoken}</Say>`;

  const fallback =
    retry < IVR_MAX_RETRIES && input.timeoutFallbackUrl
      ? `<Redirect method="POST">${escapeXml(input.timeoutFallbackUrl)}</Redirect>`
      : `<Say language="${lang}">${escapeXml(SCRIPT_COPY[input.locale].goodbye)}</Say><Hangup/>`;

  const gatherAttrs =
    mode === "units"
      ? `input="speech dtmf" language="${lang}" numDigits="4" finishOnKey="#" timeout="10" method="POST" action="${action}"`
      : `input="speech dtmf" language="${lang}" numDigits="1" timeout="10" method="POST" action="${action}"`;

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Gather ${gatherAttrs}>`,
    `    ${mediaNode}`,
    `  </Gather>`,
    `  ${fallback}`,
    `</Response>`,
  ].join("\n");
}

export function buildVoteResultXml(input: {
  digit: string | null;
  locale: IvrXmlLocale;
  retryCount: number;
  actionUrl: string;
  message: string;
  audioUrl?: string | null;
}): string {
  const lang = VOICE_LANG[input.locale];
  const copy = SCRIPT_COPY[input.locale];

  if (input.digit === "1" || input.digit === "2") {
    const confirmation = input.digit === "1" ? copy.confirmed : copy.declined;
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<Response>`,
      `  <Say language="${lang}">${escapeXml(confirmation)}</Say>`,
      `  <Hangup/>`,
      `</Response>`,
    ].join("\n");
  }

  if (input.retryCount < IVR_MAX_RETRIES) {
    return buildPromptGatherXml({
      actionUrl: input.actionUrl,
      message: input.message,
      locale: input.locale,
      audioUrl: input.audioUrl,
      retryCount: input.retryCount + 1,
    });
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<Response>`,
    `  <Say language="${lang}">${escapeXml(copy.goodbye)}</Say>`,
    `  <Hangup/>`,
    `</Response>`,
  ].join("\n");
}
