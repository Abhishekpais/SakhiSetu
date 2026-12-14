import { speech } from "@/integrations/sarvam";

export async function POST(request: Request): Promise<Response> {
  let body: { text?: string; locale?: string };
  try {
    body = (await request.json()) as { text?: string; locale?: string };
  } catch {
    return new Response("bad request", { status: 400 });
  }

  const text = (body.text ?? "").trim().slice(0, 400);
  if (!text) return new Response("bad request", { status: 400 });

  try {
    const audio = await speech().synthesize({ text, locale: body.locale ?? "en" });
    if (!audio) {
      // Mock mode: the browser falls back to on-device speech synthesis.
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    return new Response(Buffer.from(audio.audioBase64, "base64"), {
      headers: { "Content-Type": audio.mimeType, "Cache-Control": "no-store" },
    });
  } catch {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }
}
