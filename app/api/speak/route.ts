import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const STYLE = "calm, confident, slightly commanding";

// Wrap raw 16-bit PCM (24 kHz, mono) in a WAV header, in case Gemini returns headerless audio.
function pcmToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

async function callGemini(url: string, key: string, body: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify(body),
  });
}

export async function POST(req: NextRequest) {
  const key = process.env.GEMINI_KEY;
  if (!key) {
    return NextResponse.json({ error: "GEMINI_KEY is missing on the server." }, { status: 500 });
  }

  const { text } = (await req.json()) as { text: string };
  const clean = (text || "").slice(0, 1000);
  if (!clean.trim()) {
    return NextResponse.json({ error: "No text to speak." }, { status: 400 });
  }

  const model = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
  const voice = process.env.GEMINI_VOICE || "Orus";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  // Current Gemini 3.8 TTS schema.
  const bodyNew = {
    contents: [
      { role: "user", parts: [{ text: clean, speechMetadata: { style: STYLE } }] },
    ],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { voice } },
    },
  };

  // Older schema, used only as a fallback if the new one is rejected.
  const bodyLegacy = {
    contents: [{ role: "user", parts: [{ text: clean }] }],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  };

  let res = await callGemini(url, key, bodyNew);
  if (res.status === 400) {
    res = await callGemini(url, key, bodyLegacy);
  }

  if (!res.ok) {
    const detail = await res.text();
    return NextResponse.json(
      { error: `Gemini TTS ${res.status}: ${detail.slice(0, 300)}` },
      { status: 502 }
    );
  }

  const data = await res.json();
  const parts: { inlineData?: { data?: string; mimeType?: string } }[] =
    data?.candidates?.[0]?.content?.parts ?? [];
  const inline = parts.find((p) => p.inlineData?.data)?.inlineData;

  if (!inline?.data) {
    return NextResponse.json({ error: "Gemini TTS returned no audio." }, { status: 502 });
  }

  let audio: Buffer = Buffer.from(inline.data, "base64");
  const mime = (inline.mimeType || "").toLowerCase();
  const isWav = audio.subarray(0, 4).toString("ascii") === "RIFF";
  if (!isWav) {
    const rate = Number(/rate=(\d+)/.exec(mime)?.[1]) || 24000;
    audio = pcmToWav(audio, rate);
  }

  return new Response(new Uint8Array(audio), {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
  });
}
