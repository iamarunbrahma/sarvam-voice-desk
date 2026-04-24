"use client";

import {
  Bot,
  ChevronDown,
  CircleStop,
  Languages,
  Loader2,
  MessageSquareText,
  Mic,
  RotateCcw,
  Send,
  Signal,
  User,
  Volume2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_LANGUAGE,
  DEFAULT_SCENARIO,
  LANGUAGE_OPTIONS,
  SCENARIO_OPTIONS,
  type LanguageCode,
  type ScenarioId,
} from "@/lib/options";

type RequestIds = {
  stt: string | null;
  chat: string | null;
  tts: string | null;
};

type TurnResponse = {
  mode: "live" | "mock";
  transcript: string;
  detectedLanguage: string | null;
  reply: string;
  audioBase64: string | null;
  audioMime: string | null;
  requestIds: RequestIds;
  warnings: string[];
  error?: string;
};

type Turn = {
  id: string;
  source: "voice" | "text";
  userText: string;
  reply: string;
  detectedLanguage: string | null;
  audioUrl: string | null;
  requestIds: RequestIds;
  warnings: string[];
  mode: "live" | "mock";
};

export function VoiceAgent({ isLiveConfigured }: { isLiveConfigured: boolean }) {
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [scenario, setScenario] = useState<ScenarioId>(DEFAULT_SCENARIO);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [autoSubmitPending, setAutoSubmitPending] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const conversationRef = useRef<HTMLDivElement | null>(null);

  const latestMode = turns.at(-1)?.mode;
  const isLive = latestMode === "live" || (latestMode === undefined && isLiveConfigured);
  const statusLabel = isLive ? "Live key" : "Mock mode";
  const statusClass = isLive
    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
    : "border-stone-300 bg-white text-stone-800";

  const canAskText = Boolean(text.trim()) && !isSubmitting && !isRecording;

  const submitTurn = useCallback(
    async ({
      blob,
      inputText,
      source,
    }: {
      blob: Blob | null;
      inputText: string;
      source: "voice" | "text";
    }) => {
      setIsSubmitting(true);
      setError(null);

      const history = turns.flatMap((turn) => [
        { role: "user" as const, content: turn.userText },
        { role: "assistant" as const, content: turn.reply },
      ]);

      const formData = new FormData();
      formData.append("language", language);
      formData.append("scenario", scenario);
      formData.append("text", inputText);
      formData.append("history", JSON.stringify(history));

      if (blob) {
        const uploadBlob = normalizeAudioBlob(blob);
        formData.append("audio", uploadBlob, getAudioFilename(uploadBlob.type));
      }

      try {
        const response = await fetch("/api/turn", {
          method: "POST",
          body: formData,
        });
        const payload = (await response.json()) as TurnResponse;

        if (!response.ok) {
          throw new Error(payload.error || "The voice agent request failed.");
        }

        const audioUrl =
          payload.audioBase64 && payload.audioMime
            ? `data:${payload.audioMime};base64,${payload.audioBase64}`
            : null;

        const newTurn: Turn = {
          id: createTurnId(),
          source,
          userText: payload.transcript || inputText,
          reply: payload.reply,
          detectedLanguage: payload.detectedLanguage,
          audioUrl,
          requestIds: payload.requestIds,
          warnings: payload.warnings,
          mode: payload.mode,
        };

        setTurns((prev) => [...prev, newTurn]);

        if (source === "voice") {
          setRecordedBlob(null);
        } else {
          setText("");
        }
      } catch (submitError) {
        setError(
          submitError instanceof Error ? submitError.message : "Request failed.",
        );
      } finally {
        setIsSubmitting(false);
      }
    },
    [language, scenario, turns],
  );

  useEffect(() => {
    if (!autoSubmitPending || !recordedBlob || isSubmitting) {
      return;
    }

    setAutoSubmitPending(false);
    submitTurn({ blob: recordedBlob, inputText: "", source: "voice" });
  }, [autoSubmitPending, recordedBlob, isSubmitting, submitTurn]);

  useEffect(() => {
    const container = conversationRef.current;
    if (!container) return;
    container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
  }, [turns.length, isSubmitting]);

  function handleTextSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canAskText) {
      if (!text.trim()) setError("Type a message before asking.");
      return;
    }
    submitTurn({ blob: null, inputText: text.trim(), source: "text" });
  }

  async function startRecording() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone recording is not available in this browser.");
      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setError("Audio recording is not available in this browser.");
      return;
    }

    setError(null);
    setRecordedBlob(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      chunksRef.current = [];
      streamRef.current = stream;
      mediaRecorderRef.current = recorder;

      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      });

      recorder.addEventListener("stop", () => {
        const type = getUploadAudioType(recorder.mimeType || mimeType || "audio/webm");
        setRecordedBlob(new Blob(chunksRef.current, { type }));
        setAutoSubmitPending(true);
        stopStream();
      });

      recorder.start();
      setIsRecording(true);
      recordingTimerRef.current = window.setTimeout(stopRecording, 30000);
    } catch (recordError) {
      stopStream();
      setIsRecording(false);
      setError(
        recordError instanceof Error
          ? recordError.message
          : "Unable to access the microphone.",
      );
    }
  }

  function stopRecording() {
    if (recordingTimerRef.current) {
      window.clearTimeout(recordingTimerRef.current);
      recordingTimerRef.current = null;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    } else {
      stopStream();
    }

    setIsRecording(false);
  }

  function stopStream() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
  }

  function resetConversation() {
    setTurns([]);
    setText("");
    setRecordedBlob(null);
    setAutoSubmitPending(false);
    setError(null);
  }

  return (
    <main className="min-h-screen bg-[#f7f5f0] px-4 py-6 text-[#1d2523] sm:px-6 lg:px-10 lg:py-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <header className="flex flex-col gap-3 border-b border-stone-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-teal-700">
              Sarvam AI demo
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Voice Desk
            </h1>
            <p className="max-w-xl text-sm text-stone-600">
              Multi-turn voice and text conversations across Indian languages, powered
              by Sarvam speech and chat APIs.
            </p>
          </div>
          <div
            className={`inline-flex items-center gap-2 self-start rounded-full border px-3 py-1.5 text-xs font-semibold ${statusClass}`}
          >
            <Signal className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
            {statusLabel}
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <form
            onSubmit={handleTextSubmit}
            className="flex flex-col gap-5 rounded-2xl border border-stone-200 bg-white p-5 shadow-[0_1px_0_rgba(29,37,35,0.04)] sm:p-6"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <ControlSelect
                label="Language"
                icon={<Languages className="h-4 w-4 text-teal-700" aria-hidden="true" />}
                value={language}
                onChange={(value) => setLanguage(value as LanguageCode)}
              >
                {LANGUAGE_OPTIONS.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.label} — {option.nativeName}
                  </option>
                ))}
              </ControlSelect>

              <ControlSelect
                label="Scenario"
                icon={<Bot className="h-4 w-4 text-amber-700" aria-hidden="true" />}
                value={scenario}
                onChange={(value) => setScenario(value as ScenarioId)}
              >
                {SCENARIO_OPTIONS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </ControlSelect>
            </div>

            <label className="flex flex-col gap-2 text-sm font-semibold text-stone-700">
              <span className="flex items-center gap-2">
                <MessageSquareText
                  className="h-4 w-4 text-stone-500"
                  aria-hidden="true"
                />
                {turns.length > 0 ? "Follow-up message" : "Customer query"}
              </span>
              <textarea
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={5}
                placeholder={
                  turns.length > 0
                    ? "Type a follow-up, or record another voice query."
                    : "Type a short customer query, or record one below."
                }
                className="min-h-32 resize-y rounded-xl border border-stone-300 bg-white px-3.5 py-3 text-base leading-6 text-stone-950 shadow-inner transition placeholder:text-stone-400 hover:border-stone-400 focus:border-teal-700 focus:outline-none"
              />
            </label>

            <div className="flex flex-col gap-3 sm:flex-row">
              <button
                type="button"
                onClick={isRecording ? stopRecording : startRecording}
                disabled={isSubmitting}
                className={`inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  isRecording
                    ? "border border-rose-300 bg-rose-600 text-white hover:bg-rose-700"
                    : "border border-teal-700 bg-teal-700 text-white hover:bg-teal-800"
                }`}
              >
                {isRecording ? (
                  <>
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white/70" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-white" />
                    </span>
                    <CircleStop className="h-4 w-4" aria-hidden="true" />
                    Stop & send
                  </>
                ) : (
                  <>
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    Record voice
                  </>
                )}
              </button>

              <button
                type="submit"
                disabled={!canAskText}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#1d2523] bg-[#1d2523] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-black disabled:cursor-not-allowed disabled:border-stone-300 disabled:bg-stone-300 disabled:text-stone-500"
              >
                {isSubmitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Send className="h-4 w-4" aria-hidden="true" />
                )}
                Ask
              </button>
            </div>

            {isRecording ? (
              <StatusPill tone="info">
                Listening… voice is sent automatically when you stop.
              </StatusPill>
            ) : null}

            {autoSubmitPending || (isSubmitting && !text) ? (
              <StatusPill tone="info">Processing your voice query…</StatusPill>
            ) : null}

            {error ? <StatusPill tone="error">{error}</StatusPill> : null}

            <p className="text-xs text-stone-500">
              Ask is for text. Voice queries are sent automatically when you stop
              recording.
            </p>
          </form>

          <section className="flex h-full flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-[0_1px_0_rgba(29,37,35,0.04)]">
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 bg-stone-50/60 px-5 py-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-stone-500">
                  Conversation
                </p>
                <h2 className="text-lg font-semibold">
                  {turns.length === 0
                    ? "Awaiting first turn"
                    : `${turns.length} turn${turns.length === 1 ? "" : "s"}`}
                </h2>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-700">
                  {turns.at(-1)?.detectedLanguage || language}
                </span>
                {turns.length > 0 ? (
                  <button
                    type="button"
                    onClick={resetConversation}
                    className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs font-semibold text-stone-600 transition hover:border-stone-300 hover:text-stone-900"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Reset
                  </button>
                ) : null}
              </div>
            </div>

            <div
              ref={conversationRef}
              className="flex max-h-[640px] min-h-[360px] flex-1 flex-col gap-5 overflow-y-auto p-5"
            >
              {turns.length === 0 && !isSubmitting ? <EmptyState /> : null}

              {turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} />
              ))}

              {isSubmitting ? <AgentTyping /> : null}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-stone-200 bg-stone-50/50 p-8 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-teal-700">
        <Bot className="h-5 w-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-semibold text-stone-700">
        Start a conversation
      </p>
      <p className="max-w-sm text-xs text-stone-500">
        Type a query and press Ask, or hit Record to talk. Follow-ups keep the
        thread going until you reset.
      </p>
    </div>
  );
}

function AgentTyping() {
  return (
    <div className="flex items-start gap-3">
      <div className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-teal-50 text-teal-700">
        <Bot className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-stone-200 bg-white px-3.5 py-2.5">
        <Dot delay="0ms" />
        <Dot delay="150ms" />
        <Dot delay="300ms" />
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="h-1.5 w-1.5 animate-bounce rounded-full bg-stone-400"
      style={{ animationDelay: delay }}
    />
  );
}

function TurnView({ turn }: { turn: Turn }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <div className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-stone-100 text-stone-700">
          <User className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="flex-1 rounded-2xl rounded-tl-sm border border-stone-200 bg-stone-50 px-3.5 py-2.5">
          <div className="mb-0.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            You
            <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-medium text-stone-600 ring-1 ring-stone-200">
              {turn.source === "voice" ? "Voice" : "Text"}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[15px] leading-6 text-stone-900">
            {turn.userText}
          </p>
        </div>
      </div>

      <div className="flex items-start gap-3">
        <div className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-teal-50 text-teal-700">
          <Bot className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="flex-1 rounded-2xl rounded-tl-sm border border-stone-200 bg-white px-3.5 py-2.5">
          <div className="mb-0.5 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-stone-500">
            <span>Agent</span>
            <span className="rounded-full bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium text-stone-600">
              {turn.detectedLanguage || "—"}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[15px] leading-6 text-stone-900">
            {turn.reply}
          </p>

          {turn.audioUrl ? (
            <div className="mt-3 rounded-xl border border-teal-200 bg-teal-50/70 p-2.5">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-teal-900">
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                Speech
              </div>
              <audio className="w-full" controls src={turn.audioUrl}>
                <track kind="captions" />
              </audio>
            </div>
          ) : null}

          {turn.warnings.length > 0 ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {turn.warnings.join(" ")}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-stone-500">
            <RequestId label="STT" value={turn.requestIds.stt} />
            <RequestId label="Chat" value={turn.requestIds.chat} />
            <RequestId label="TTS" value={turn.requestIds.tts} />
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusPill({
  tone,
  children,
}: {
  tone: "info" | "error";
  children: React.ReactNode;
}) {
  const classes =
    tone === "error"
      ? "border-rose-200 bg-rose-50 text-rose-900"
      : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <p className={`rounded-xl border px-3 py-2 text-sm font-medium ${classes}`}>
      {children}
    </p>
  );
}

function ControlSelect({
  label,
  icon,
  value,
  onChange,
  children,
}: {
  label: string;
  icon: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-2 text-sm font-semibold text-stone-700">
      <span className="flex items-center gap-2">
        {icon}
        {label}
      </span>
      <span className="relative grid">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="col-start-1 row-start-1 h-11 w-full appearance-none rounded-xl border border-stone-300 bg-white px-3 pr-10 text-sm font-medium text-stone-950 shadow-inner transition hover:border-stone-400 focus:border-teal-700 focus:outline-none forced-colors:appearance-auto"
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none col-start-1 row-start-1 mr-3 h-4 w-4 self-center justify-self-end text-stone-500 forced-colors:hidden"
          aria-hidden="true"
        />
      </span>
    </label>
  );
}

function RequestId({ label, value }: { label: string; value: string | null }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <span className="font-semibold text-stone-600">{label}</span>
      <span className="max-w-[140px] truncate font-mono text-stone-500">
        {value || "n/a"}
      </span>
    </span>
  );
}

function createTurnId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `turn-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getSupportedMimeType() {
  const candidates = ["audio/webm", "audio/mp4", "audio/webm;codecs=opus"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function normalizeAudioBlob(blob: Blob) {
  const type = getUploadAudioType(blob.type);
  return blob.type === type ? blob : new Blob([blob], { type });
}

function getUploadAudioType(type: string) {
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
  if (type === "audio/mp4") {
    return "sarvam-voice-query.m4a";
  }

  if (type === "video/webm") {
    return "sarvam-voice-query.webm";
  }

  return "sarvam-voice-query.webm";
}
