import { NextResponse } from "next/server";
import {
  DEFAULT_LANGUAGE,
  DEFAULT_SCENARIO,
  isLanguageCode,
  isScenarioId,
} from "@/lib/options";
import { runMockTurn } from "@/lib/mock";
import { hasSarvamKey, runLiveTurn, type HistoryMessage } from "@/lib/sarvam";

export const runtime = "nodejs";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 10;
const rateLimitBuckets = new Map<string, number[]>();

export async function POST(request: Request) {
  try {
    const clientKey = getClientKey(request);
    const retryAfterSeconds = checkRateLimit(clientKey);
    if (retryAfterSeconds !== null) {
      return NextResponse.json(
        {
          error: `Rate limit hit (${RATE_LIMIT_MAX_REQUESTS} requests/min). Try again in ${retryAfterSeconds}s.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfterSeconds) },
        },
      );
    }

    const formData = await request.formData();
    const text = getString(formData.get("text")).trim();
    const language = parseLanguage(formData.get("language"));
    const scenario = parseScenario(formData.get("scenario"));
    const audio = getAudioFile(formData.get("audio"));
    const history = parseHistory(formData.get("history"));

    if (!text && !audio) {
      return NextResponse.json(
        { error: "Enter text or record a voice query." },
        { status: 400 },
      );
    }

    const result = hasSarvamKey()
      ? await runLiveTurn({ text, audio, language, scenario, history })
      : runMockTurn({ text, language, scenario, history });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 502 },
    );
  }
}

function getClientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim();
  }
  return request.headers.get("x-real-ip") ?? "anonymous";
}

function checkRateLimit(key: string): number | null {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (rateLimitBuckets.get(key) ?? []).filter((t) => t > cutoff);

  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0];
    return Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
  }

  timestamps.push(now);
  rateLimitBuckets.set(key, timestamps);

  if (rateLimitBuckets.size > 1000) {
    for (const [k, ts] of rateLimitBuckets) {
      if (ts.every((t) => t <= cutoff)) rateLimitBuckets.delete(k);
    }
  }

  return null;
}

function parseHistory(value: FormDataEntryValue | null): HistoryMessage[] {
  if (typeof value !== "string" || !value) {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is HistoryMessage =>
          item &&
          typeof item === "object" &&
          (item.role === "user" || item.role === "assistant") &&
          typeof item.content === "string" &&
          item.content.length > 0,
      )
      .slice(-20);
  } catch {
    return [];
  }
}

function getString(value: FormDataEntryValue | null) {
  return typeof value === "string" ? value : "";
}

function parseLanguage(value: FormDataEntryValue | null) {
  return isLanguageCode(value) ? value : DEFAULT_LANGUAGE;
}

function parseScenario(value: FormDataEntryValue | null) {
  return isScenarioId(value) ? value : DEFAULT_SCENARIO;
}

function getAudioFile(value: FormDataEntryValue | null) {
  if (value instanceof File && value.size > 0) {
    const type = normalizeUploadMimeType(value.type);
    return type === value.type ? value : new File([value], getAudioFilename(type), { type });
  }

  return null;
}

function normalizeUploadMimeType(type: string) {
  const mediaType = type.split(";")[0]?.trim().toLowerCase();

  if (mediaType === "audio/webm" || mediaType === "video/webm") {
    return mediaType;
  }

  if (mediaType === "audio/mp4" || mediaType === "audio/x-m4a") {
    return "audio/mp4";
  }

  return mediaType || "audio/webm";
}

function getAudioFilename(type: string) {
  return type === "audio/mp4" ? "voice-query.m4a" : "voice-query.webm";
}
