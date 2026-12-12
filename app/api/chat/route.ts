import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const SYSTEM = `You are Ultron, a personal voice AI assistant. Your replies are spoken aloud.
- Calm, confident, a little commanding. Never rude.
- Keep replies to 1-3 short sentences unless asked for detail.
- Plain text only: no markdown, no lists, no emojis.
- Reply in the language the user speaks (English, Hindi or Hinglish).
- You cannot yet access YouTube, Calendar or stocks. If asked, say that module is not connected yet.
- Never invent facts about the user. If you don't know, say so.`;

type Msg = { role: "user" | "ultron"; text: string };

export async function POST(req: NextRequest) {
  const key = process.env.GEMINI_KEY;
  if (!key) {
    return NextResponse.json({ error: "GEMINI_KEY is missing on the server." }, { status: 500 });
  }

  const { messages } = (await req.json()) as { messages: Msg[] };
  const models = [
    process.env.GEMINI_MODEL || "gemini-3.8-flash",
    process.env.GEMINI_FALLBACK_MODEL || "gemini-3.5-flash-lite",
  ].filter((m, i, a) => a.indexOf(m) === i);

  const contents = messages.slice(-20).map((m) => ({
    role: m.role === "user" ? "user" : "model",
    parts: [{ text: m.text }],
  }));

  // Free tier: try Flash first, fall back to Flash-Lite on rate limit / overload.
  let res: Response | null = null;
  for (const model of models) {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents,
        }),
      }
    );
    if (res.ok) break;
    if (![404, 429, 500, 503].includes(res.status)) break;
  }

  if (!res || !res.ok) {
    const detail = res ? await res.text() : "no response";
    return NextResponse.json(
      { error: `Gemini ${res?.status ?? ""}: ${detail.slice(0, 300)}` },
      { status: 502 }
    );
  }

  const data = await res.json();
  const parts: { text?: string }[] = data?.candidates?.[0]?.content?.parts ?? [];
  const reply = parts.map((p) => p.text ?? "").join("").trim();

  return NextResponse.json({ reply: reply || "I have nothing to say." });
}
