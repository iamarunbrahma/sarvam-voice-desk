# Sarvam Voice Desk

Multi-turn voice and text conversations across 11 Indian languages, powered by [Sarvam AI](https://sarvam.ai)'s speech and chat APIs.

**Live demo:** https://sarvam-two.vercel.app

## What it demos

A full round-trip voice agent over one HTTP request:

1. **Speech-to-text** (`saaras:v3`) transcribes the user's recording
2. **Chat** (`sarvam-30b`) generates a contextual reply using prior turns
3. **Text-to-speech** (`bulbul:v3`) synthesizes the reply as audio

Three scenarios are preconfigured — clinic appointment, payment reminder, and civic helpdesk — so the same pipeline reacts as a different persona depending on what the user is solving.

## Features

- **11 Indian languages**: Hindi, Tamil, Telugu, Kannada, Bengali, Marathi, Gujarati, Malayalam, Punjabi, Odia, English
- **Multi-turn**: history is threaded back into the chat call, so follow-ups are coherent
- **Voice auto-submit**: stop recording and the turn is sent automatically (text has an explicit `Ask` button)
- **Mock mode**: works without an API key for offline development
- **Live mode**: set `SARVAM_API_KEY` and the same code paths hit Sarvam

## Stack

- **Next.js 16** (App Router, React 19)
- **TypeScript**
- **Tailwind CSS v4**
- **lucide-react** icons
- **Sarvam APIs**: `/speech-to-text`, `/v1/chat/completions`, `/text-to-speech`

## Run locally

```bash
npm install
cp .env.example .env.local
# edit .env.local and add: SARVAM_API_KEY=your_key_here
npm run dev
```

Open http://localhost:3000. If `SARVAM_API_KEY` is unset the app runs in mock mode (fallback replies, no network calls).

## Architecture

```
components/VoiceAgent.tsx     Client: conversation thread, recorder, auto-submit
app/api/turn/route.ts         Server: form parsing, rate limit, mock/live dispatch
lib/sarvam.ts                 Live path: STT → Chat → TTS
lib/mock.ts                   Mock path: fallback strings per language
lib/options.ts                Language and scenario registry
```

Each turn is a single `POST /api/turn` with `language`, `scenario`, `text`, optional `audio`, and a JSON `history` of prior messages. The route returns the transcript, reply, audio as base64, and request IDs for each Sarvam call.

## Deploy

The production instance is deployed on Vercel with `SARVAM_API_KEY` set as an environment variable. Any push to `main` redeploys.

## Links

- Sarvam docs: https://docs.sarvam.ai/
- Sarvam dashboard: https://dashboard.sarvam.ai/
- Made-with-Sarvam showcase: https://madewith.sarvam.ai/

## License

MIT
