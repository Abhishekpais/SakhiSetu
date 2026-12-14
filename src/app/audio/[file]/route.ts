import { readPromptAudio } from "@/integrations/frejun";

export async function GET(
  _request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const { file } = await context.params;
  const audio = await readPromptAudio(file);
  if (!audio) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(new Uint8Array(audio.buffer), {
    status: 200,
    headers: {
      "Content-Type": audio.contentType,
      "Content-Length": String(audio.buffer.length),
      "Cache-Control": "no-store",
    },
  });
}
