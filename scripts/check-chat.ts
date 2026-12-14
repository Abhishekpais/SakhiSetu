import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (match && match[1] && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

const key = process.env.SARVAM_API_KEY ?? "";
if (!key) {
  console.log("no SARVAM_API_KEY set");
  process.exit(0);
}

const model = process.env.SARVAM_CHAT_MODEL ?? "sarvam-105b-conversations";

async function ask(locale: "hi" | "kn", question: string) {
  const started = Date.now();
  const res = await fetch("https://api.sarvam.ai/v1/chat/completions", {
    method: "POST",
    headers: { "api-subscription-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 300,
      messages: [
        {
          role: "system",
          content: `Answer in ${locale === "kn" ? "Kannada" : "Hindi"}. Use only the FACTS. Never state an amount that is not in FACTS. Under 40 words.`,
        },
        {
          role: "user",
          content: `FACTS:\nOrder ORD-1002 status VOTE_PASSED, 80 units, invoice total ₹36,750.00, vote passed 6 yes 2 no.\n\nQUESTION: ${question}`,
        },
      ],
    }),
    signal: AbortSignal.timeout(60000),
  });
  const raw = await res.text();
  let answer = "";
  let error = "";
  try {
    const json = JSON.parse(raw) as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
    answer = json.choices?.[0]?.message?.content?.trim() ?? "";
    error = json.error?.message ?? "";
  } catch {
    error = raw.slice(0, 120);
  }
  console.log(`${locale} ${model}: ${res.status} in ${Date.now() - started}ms`);
  console.log(`  ${answer || error}`);
}

await ask("hi", "अगला कदम क्या है?");
await ask("kn", "ಮುಂದಿನ ಹೆಜ್ಜೆ ಏನು?");
