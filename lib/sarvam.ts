import {
  getLanguage,
  getScenario,
  type LanguageCode,
  type ScenarioId,
} from "@/lib/options";

const SARVAM_BASE_URL = "https://api.sarvam.ai";
const CHAT_MODEL = "sarvam-30b";
const STT_MODEL = "saaras:v3";
const TTS_MODEL = "bulbul:v3";

export type TurnResult = {
  mode: "live" | "mock";
  transcript: string;
  detectedLanguage: LanguageCode | string | null;
  reply: string;
  audioBase64: string | null;
  audioMime: string | null;
  requestIds: {
    stt: string | null;
    chat: string | null;
    tts: string | null;
  };
  warnings: string[];
};

type SttResponse = {
  request_id?: string | null;
  transcript?: string;
  language_code?: string | null;
};

type ChatResponse = {
  id?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | Array<{ text?: string; content?: string }> | null;
      reasoning_content?: string | null;
      refusal?: string | null;
    };
  }>;
  usage?: {
    completion_tokens?: number;
    prompt_tokens?: number;
    total_tokens?: number;
  } | null;
};

type ChatMessageContent = NonNullable<
  NonNullable<ChatResponse["choices"]>[number]["message"]
>["content"];

type TtsResponse = {
  request_id?: string | null;
  audios?: string[];
};

export function hasSarvamKey() {
  return Boolean(process.env.SARVAM_API_KEY?.trim());
}

export type HistoryMessage = { role: "user" | "assistant"; content: string };

export async function runLiveTurn({
  text,
  audio,
  language,
  scenario,
  history,
}: {
  text: string;
  audio: File | null;
  language: LanguageCode;
  scenario: ScenarioId;
  history: HistoryMessage[];
}): Promise<TurnResult> {
  const warnings: string[] = [];
  let transcript = text;
  let detectedLanguage: string | null = language;
  let sttRequestId: string | null = null;

  if (audio) {
    const stt = await transcribeAudio(audio, language);
    transcript = stt.transcript?.trim() || text;
    detectedLanguage = stt.language_code ?? language;
    sttRequestId = stt.request_id ?? null;

    if (!transcript) {
      throw new Error(
        "We couldn't hear any speech in that recording. Check your mic permissions and try again — speak close to the mic.",
      );
    }
  }

  if (!transcript.trim()) {
    throw new Error("Please enter text or record a voice query.");
  }

  const chat = await createReply({
    transcript,
    language,
    scenario,
    history,
  });

  let ttsRequestId: string | null = null;
  let audioBase64: string | null = null;

  try {
    const tts = await synthesizeSpeech(chat.reply, language);
    ttsRequestId = tts.request_id ?? null;
    audioBase64 = tts.audios?.[0] ?? null;
  } catch (error) {
    warnings.push(toPublicError(error, "Sarvam TTS failed, but the text reply is available."));
  }

  return {
    mode: "live",
    transcript,
    detectedLanguage,
    reply: chat.reply,
    audioBase64,
    audioMime: audioBase64 ? "audio/wav" : null,
    requestIds: {
      stt: sttRequestId,
      chat: chat.requestId,
      tts: ttsRequestId,
    },
    warnings,
  };
}

async function transcribeAudio(audio: File, language: LanguageCode): Promise<SttResponse> {
  const formData = new FormData();
  formData.append("file", audio, audio.name || "voice-query.webm");
  formData.append("model", STT_MODEL);
  formData.append("mode", "transcribe");
  formData.append("language_code", language);

  const response = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
    method: "POST",
    headers: authHeaders(),
    body: formData,
  });

  return readSarvamJson<SttResponse>(response, "speech-to-text");
}

async function createReply({
  transcript,
  language,
  scenario,
  history,
}: {
  transcript: string;
  language: LanguageCode;
  scenario: ScenarioId;
  history: HistoryMessage[];
}): Promise<{ requestId: string | null; reply: string }> {
  const selectedLanguage = getLanguage(language);
  const selectedScenario = getScenario(scenario);
  const response = await fetch(`${SARVAM_BASE_URL}/v1/chat/completions`, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: CHAT_MODEL,
      temperature: 0.2,
      max_tokens: 4000,
      reasoning_effort: null,
      messages: [
        {
          role: "system",
          content: [
            `You are a ${selectedScenario.agentName} for Indian users.`,
            selectedScenario.prompt,
            `Reply in ${selectedLanguage.label} (${selectedLanguage.code}).`,
            "Keep the final answer natural for voice playback and under two short sentences.",
            "Ask at most one follow-up question when required.",
            "Do not invent booking IDs, payment confirmations, or government complaint numbers.",
            "Use the prior conversation to give a coherent follow-up reply.",
          ].join(" "),
        },
        ...history.map((message) => ({
          role: message.role,
          content: message.content,
        })),
        {
          role: "user",
          content: transcript,
        },
      ],
    }),
  });

  const data = await readSarvamJson<ChatResponse>(response, "chat completion");
  const choice = data.choices?.[0];
  const reply = extractAssistantContent(choice?.message?.content);

  if (!reply) {
    const finishReason = choice?.finish_reason ?? "unknown";
    const completionTokens = data.usage?.completion_tokens ?? "unknown";
    throw new Error(
      `Sarvam returned no final answer. finish_reason=${finishReason}, completion_tokens=${completionTokens}.`,
    );
  }

  return {
    requestId: data.id ?? null,
    reply,
  };
}

async function synthesizeSpeech(text: string, language: LanguageCode): Promise<TtsResponse> {
  const response = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      text: text.slice(0, 2400),
      target_language_code: language,
      model: TTS_MODEL,
      speaker: "shubh",
      pace: 1,
      speech_sample_rate: 24000,
      output_audio_codec: "wav",
      temperature: 0.6,
    }),
  });

  return readSarvamJson<TtsResponse>(response, "text-to-speech");
}

function authHeaders() {
  const apiKey = process.env.SARVAM_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("SARVAM_API_KEY is not configured.");
  }

  return {
    "api-subscription-key": apiKey,
  };
}

function extractAssistantContent(content: ChatMessageContent) {
  const text = Array.isArray(content)
    ? content.map((part) => part.text ?? part.content ?? "").join("\n")
    : content;

  if (!text) {
    return "";
  }

  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

async function readSarvamJson<T>(response: Response, label: string): Promise<T> {
  const text = await response.text();
  const data = text ? tryParseJson(text) : null;

  if (!response.ok) {
    const message =
      getNestedMessage(data) || text.slice(0, 400) || "No error details returned.";
    throw new Error(`Sarvam ${label} failed (${response.status}): ${message}`);
  }

  return (data ?? {}) as T;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function getNestedMessage(data: unknown): string | null {
  if (!data || typeof data !== "object") {
    return null;
  }

  const record = data as Record<string, unknown>;
  const error = record.error;

  if (typeof error === "string") {
    return error;
  }

  if (error && typeof error === "object") {
    const message = (error as Record<string, unknown>).message;
    return typeof message === "string" ? message : null;
  }

  return typeof record.message === "string" ? record.message : null;
}

function toPublicError(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}
