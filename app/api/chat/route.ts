import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

function systemPrompt() {
  const now = new Date().toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "full",
    timeStyle: "short",
  });
  return `You are Ultron, a personal voice AI assistant. Your replies are spoken aloud.
- Calm, confident, a little commanding. Never rude.
- Keep replies to 1-3 short sentences unless asked for detail.
- Plain text only: no markdown, no lists, no emojis.
- Reply in the language the user speaks (English, Hindi or Hinglish).
- The current date and time in India is: ${now}.
- You cannot yet access YouTube, Calendar or stocks. If asked, say that module is not connected yet.
- Never invent facts about the user. If you don't know, say so.`;
}

type Msg = { role: "user" | "ultron"; text: string };

async function askGroq(messages: Msg[], key: string): Promise<string> {
  const model = process.env.GROQ_MODEL || "llama-3.1-8b-instant";
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      max_tokens: 300,
      temperature: 0.6,
      messages: [
        { role: "system", content: systemPrompt() },
        ...messages.slice(-20).map((m) => ({
          role: m.role === "user" ? "user" : "assistant",
          content: m.text,
        })),
      ],
    }),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  return (data?.choices?.[0]?.message?.content ?? "").trim();
}

async function askGemini(messages: Msg[], key: string): Promise<string> {
  const model = process.env.GEMINI_MODEL || "gemini-3.8-flash";
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt() }] },
        contents: messages.slice(-20).map((m) => ({
          role: m.role === "user" ? "user" : "model",
          parts: [{ text: m.text }],
        })),
        generationConfig: {
          maxOutputTokens: 300,
          thinkingConfig: { thinkingLevel: process.env.GEMINI_THINKING || "low" },
        },
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  const parts: { text?: string }[] = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p) => p.text ?? "").join("").trim();
}

export async function POST(req: NextRequest) {
  const groqKey = process.env.GROQ_KEY;
  const geminiKey = process.env.GEMINI_KEY;
  if (!groqKey && !geminiKey) {
    return NextResponse.json(
      { error: "Set GROQ_KEY (and/or GEMINI_KEY) on the server." },
      { status: 500 }
    );
  }

  const { messages } = (await req.json()) as { messages: Msg[] };

  try {
    let reply = "";
    if (groqKey) {
      try {
        reply = await askGroq(messages, groqKey);
      } catch (e) {
        if (!geminiKey) throw e; // no backup available
      }
    }
    if (!reply && geminiKey) reply = await askGemini(messages, geminiKey);
    return NextResponse.json({ reply: reply || "I have nothing to say." });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Chat failed." },
      { status: 502 }
    );
  }
                           }
