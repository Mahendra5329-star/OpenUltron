import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const key = process.env.ELEVENLABS_KEY;
  const voice = process.env.VOICE_ID;
  if (!key || !voice) {
    return NextResponse.json(
      { error: "ELEVENLABS_KEY or VOICE_ID is missing on the server." },
      { status: 500 }
    );
  }

  const { text } = (await req.json()) as { text: string };

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_64`,
    {
      method: "POST",
      headers: {
        "xi-api-key": key,
        "Content-Type": "application/json",
        Accept: "audio/mpeg",
      },
      body: JSON.stringify({
        text: (text || "").slice(0, 1000),
        model_id: process.env.ELEVENLABS_MODEL || "eleven_flash_v2_5",
      }),
    }
  );

  if (!res.ok) {
    const detail = await res.text();
    return NextResponse.json(
      { error: `ElevenLabs ${res.status}: ${detail.slice(0, 300)}` },
      { status: 502 }
    );
  }

  return new Response(res.body, {
    headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" },
  });
}
