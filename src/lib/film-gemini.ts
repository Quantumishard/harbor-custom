import { GEMINI_MODELS } from "./film-gemini-models";
import { safeFetchStream } from "./safe-fetch";
import { FILM_GEMINI_KEY, getSecret } from "./secret-store";

export async function geminiPicks(
  profile: string,
  model: string,
  prompt: string,
  preview: (text: string) => void,
  request = safeFetchStream,
) {
  if (!GEMINI_MODELS.some((m) => m.id === model)) throw Error("model");
  const key = getSecret(FILM_GEMINI_KEY + "." + profile)?.trim();
  if (!key) throw "gemini-missing";
  const signal = AbortSignal.timeout(90000);
  const response = await request(
    "https://generativelanguage.googleapis.com/v1beta/models/" +
      model +
      ":streamGenerateContent?alt=sse",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
      signal,
    },
  );
  if (response.status === 429) throw "limit";
  if ([400, 401, 403].includes(response.status)) throw "gemini-key";
  if (!response.ok || !response.body) throw Error("gemini");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let text = "";
  let finished = false;
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (!finished) {
      const { value, done } = await reader.read();
      const lines = (buffer + (value ?? "")).split(/\r?\n/);
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const event = JSON.parse(line.slice(5));
        if (event.error) throw Error("gemini");
        const candidate = event.candidates?.[0];
        if (!candidate) continue;
        if (candidate.finishReason && candidate.finishReason !== "STOP") throw Error("gemini");
        for (const part of candidate.content?.parts ?? []) {
          if (part.thought || typeof part.text !== "string") continue;
          text += part.text;
          preview(text);
        }
        if (candidate.finishReason === "STOP") finished = true;
      }
      if (done) break;
    }
    if (!finished) throw Error("incomplete");
    return text;
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
  }
}
