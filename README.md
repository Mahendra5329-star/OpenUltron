# Ultron (Step 1: voice + brain)

Tap the glowing core, speak, and Ultron answers in your ElevenLabs voice using the free Gemini API (Flash, with Flash-Lite fallback).

## Env vars
GEMINI_KEY (free key: https://aistudio.google.com/apikey), ELEVENLABS_KEY, VOICE_ID. See .env.example.
Add the same in Vercel > Settings > Environment Variables.

## Run locally
Copy .env.example to .env.local and fill it in, then:
npm install && npm run dev

## Deploy
Push to GitHub, import in Vercel (framework: Next.js), add env vars, deploy.
