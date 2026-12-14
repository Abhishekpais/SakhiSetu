import { existsSync, readFileSync } from "node:fs";

if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const match = line.match(/^([A-Z0-9_]+)="?(.*?)"?$/);
    if (match && match[1] && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

const key = process.env.GEMINI_API_KEY ?? "";
const model = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";
if (!key) {
  console.log("no key set");
  process.exit(0);
}

const started = Date.now();
try {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: "Reply with the single word OK." }] }],
      generationConfig: { maxOutputTokens: 100, temperature: 0 },
    }),
    signal: AbortSignal.timeout(60000),
  });
  const raw = await res.text();
  const json = JSON.parse(raw) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    error?: { message?: string };
  };
  const answer = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? "";
  console.log(`${model}: ${res.status} in ${Date.now() - started}ms ${answer ? `→ "${answer.slice(0, 40)}"` : (json.error?.message ?? raw).slice(0, 120)}`);
} catch (error) {
  console.log(`${model}: FAILED ${(error as Error).name} after ${Date.now() - started}ms`);
}
