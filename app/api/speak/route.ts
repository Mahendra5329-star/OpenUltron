import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const STYLE = "calm, confident, slightly commanding";
const GROQ_CHUNK = 190; // Orpheus accepts short inputs per request

/* ---------- WAV helpers ---------- */
function makeWav(pcm: Buffer, sampleRate = 24000, channels = 1, bits = 16): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write("WAVE", 8);
  h.write("fmt ", 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE((sampleRate * channels * bits) / 8, 28);
  h.writeUInt16LE((channels * bits) / 8, 32);
  h.writeUInt16LE(bits, 34);
  h.write("data", 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

// Pull raw PCM + format out of a WAV file (tolerates streaming-style headers).
function parseWav(buf: Buffer) {
  const sampleRate = buf.readUInt32LE(24);
  const channels = buf.readUInt16LE(22);
  const bits = buf.readUInt16LE(34);
  const idx = buf.indexOf("data", 12, "ascii");
  const start = idx >= 0 ? idx + 8 : 44;
  return { pcm: buf.subarray(start), sampleRate, channels, bits };
}

function wavResponse(wav: Buffer) {
  return new Response(new Uint8Array(wav), {
    headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" },
  });
}

/* ---------- Text chunking for Groq ---------- */
function chunkText(text: string, max = GROQ_CHUNK): string[] {
  const sentences = text.match(/[^.!?\n]+[.!?]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length > max && cur) {
      chunks.push(cur.trim());
      cur = "";
    }
    if (s.length > max) {
      for (let i = 0; i < s.length; i += max) chunks.push(s.slice(i, i + max).trim());
    } else {
      cur += s;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.slice(0, 4); // keep latency and quota sane
}

/* ---------- Groq TTS (primary, English) ---------- */
async function groqTTS(text: string, key: string): Promise<Buffer> {
  const model = process.env.GROQ_TTS_MODEL || "canopylabs/orpheus-v1-english";
  const voice = process.env.GROQ_VOICE || "troy";
  const parts = chunkText(text);

  const wavs = await Promise.all(
    parts.map(async (input) => {
      const res = await fetch("https://api.groq.com/openai/v1/audio/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, input, voice, response_format: "wav" }),
      });
      if (!res.ok) throw new Error(`Groq TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);
      return Buffer.from(await res.arrayBuffer());
    })
  );

  if (wavs.length === 1) return wavs[0];
  const first = parseWav(wavs[0]);
  const pcm = Buffer.concat(wavs.map((w) => parseWav(w).pcm));
  return makeWav(pcm, first.sampleRate, first.channels, first.bits);
}

/* ---------- Gemini TTS (backup, also used for Hindi) ---------- */
async function geminiTTS(text: string, key: string): Promise<Buffer> {
  const model = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
  const voice = process.env.GEMINI_VOICE || "Orus";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const call = (body: unknown) =>
    fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify(body),
    });

  let res = await call({
    contents: [{ role: "user", parts: [{ text, speechMetadata: { style: STYLE } }] }],
    generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice } } },
  });
  if (res.status === 400) {
    res = await call({
      contents: [{ role: "user", parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
      },
    });
  }
  if (!res.ok) throw new Error(`Gemini TTS ${res.status}: ${(await res.text()).slice(0, 300)}`);

  const data = await res.json();
  const parts: { inlineData?: { data?: string; mimeType?: string } }[] =
    data?.candidates?.[0]?.content?.parts ?? [];
  const inline = parts.find((p) => p.inlineData?.data)?.inlineData;
  if (!inline?.data) throw new Error("Gemini TTS returned no audio.");

  let audio: Buffer = Buffer.from(inline.data, "base64");
  if (audio.subarray(0, 4).toString("ascii") !== "RIFF") {
    const rate = Number(/rate=(\d+)/.exec((inline.mimeType || "").toLowerCase())?.[1]) || 24000;
    audio = makeWav(audio, rate);
  }
  return audio;
}

/* ---------- Route ---------- */
export async function POST(req: NextRequest) {
  const groqKey = process.env.GROQ_KEY;
  const geminiKey = process.env.GEMINI_KEY;
  if (!groqKey && !geminiKey) {
    return NextResponse.json({ error: "Set GROQ_KEY (and/or GEMINI_KEY)." }, { status: 500 });
  }

  const { text } = (await req.json()) as { text: string };
  const clean = (text || "").slice(0, 700);
  if (!clean.trim()) {
    return NextResponse.json({ error: "No text to speak." }, { status: 400 });
  }

  // Groq's Orpheus voices are English-only; send Hindi (Devanagari) to Gemini.
  const hasHindi = /[\u0900-\u097F]/.test(clean);
  const errors: string[] = [];

  if (groqKey && !hasHindi) {
    try {
      return wavResponse(await groqTTS(clean, groqKey));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "Groq TTS failed.");
    }
  }
  if (geminiKey) {
    try {
      return wavResponse(await geminiTTS(clean, geminiKey));
    } catch (e) {
      errors.push(e instanceof Error ? e.message : "Gemini TTS failed.");
    }
  }
  return NextResponse.json({ error: errors.join(" | ") || "Speech failed." }, { status: 502 });
          }
