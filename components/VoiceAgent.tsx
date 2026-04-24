"use client";

import {
  BadgeCheck,
  Bot,
  CalendarCheck2,
  Check,
  ChevronDown,
  CircleStop,
  Copy,
  ExternalLink,
  LifeBuoy,
  Loader2,
  MessageSquareText,
  Mic,
  Receipt,
  RotateCcw,
  Send,
  Signal,
  Sparkles,
  Volume2,
  Zap,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  DEFAULT_LANGUAGE,
  DEFAULT_SCENARIO,
  LANGUAGE_OPTIONS,
  SCENARIO_OPTIONS,
  getScenario,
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

const scenarioIcon: Record<ScenarioId, React.ComponentType<{ className?: string }>> = {
  appointment: CalendarCheck2,
  payment: Receipt,
  helpdesk: LifeBuoy,
};

const MIN_RECORDING_MS = 500;
const MIN_PEAK_LEVEL = 0.03;

export function VoiceAgent({ isLiveConfigured }: { isLiveConfigured: boolean }) {
  const [language, setLanguage] = useState<LanguageCode>(DEFAULT_LANGUAGE);
  const [scenario, setScenario] = useState<ScenarioId>(DEFAULT_SCENARIO);
  const [text, setText] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittingSource, setSubmittingSource] = useState<"voice" | "text" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [autoSubmitPending, setAutoSubmitPending] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const conversationRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const recordingStartRef = useRef<number>(0);
  const peakLevelRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);

  const selectedScenario = getScenario(scenario);
  const latestMode = turns.at(-1)?.mode;
  const isLive = latestMode === "live" || (latestMode === undefined && isLiveConfigured);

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
      setSubmittingSource(source);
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
        setSubmittingSource(null);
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

  useLayoutEffect(() => {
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
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);

      chunksRef.current = [];
      streamRef.current = stream;
      mediaRecorderRef.current = recorder;
      peakLevelRef.current = 0;
      recordingStartRef.current = Date.now();
      startLevelMonitor(stream);

      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      });

      recorder.addEventListener("stop", () => {
        const durationMs = Date.now() - recordingStartRef.current;
        const peak = peakLevelRef.current;
        stopLevelMonitor();

        if (durationMs < MIN_RECORDING_MS) {
          setError(
            "That recording was too short. Press Record and speak for at least a second.",
          );
          chunksRef.current = [];
          stopStream();
          return;
        }

        if (peak < MIN_PEAK_LEVEL) {
          setError(
            "We didn't pick up any audio. Check your mic permissions and try again, speaking close to the mic.",
          );
          chunksRef.current = [];
          stopStream();
          return;
        }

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
    stopLevelMonitor();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    mediaRecorderRef.current = null;
  }

  function startLevelMonitor(stream: MediaStream) {
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);

    audioCtxRef.current = ctx;
    const data = new Uint8Array(analyser.fftSize);

    const tick = () => {
      if (!audioCtxRef.current) return;
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (let i = 0; i < data.length; i += 1) {
        const deviation = Math.abs(data[i] - 128) / 128;
        if (deviation > peak) peak = deviation;
      }
      if (peak > peakLevelRef.current) peakLevelRef.current = peak;
      levelRafRef.current = requestAnimationFrame(tick);
    };

    levelRafRef.current = requestAnimationFrame(tick);
  }

  function stopLevelMonitor() {
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  }

  function resetConversation() {
    setTurns([]);
    setText("");
    setRecordedBlob(null);
    setAutoSubmitPending(false);
    setError(null);
  }

  function applyExample(prompt: string) {
    setText(prompt);
    textareaRef.current?.focus();
  }

  return (
    <main className="min-h-screen px-4 py-6 text-[color:var(--foreground)] sm:px-6 lg:px-10 lg:py-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[color:var(--accent-warm-soft)] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--accent-warm)]">
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                Sarvam AI demo
              </span>
            </div>
            <h1 className="text-4xl font-semibold leading-[1.05] tracking-[-0.02em] sm:text-5xl">
              Voice Desk
            </h1>
            <p className="max-w-xl text-[15px] leading-6 text-[color:var(--muted)]">
              Multi-turn voice and text conversations across 11 Indian languages,
              powered by Sarvam's speech and chat APIs.
            </p>
          </div>
          <StatusBadge live={isLive} />
        </header>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)]">
          <form
            onSubmit={handleTextSubmit}
            className="flex flex-col gap-6 rounded-3xl border border-[color:var(--border)] bg-[color:var(--card)] p-5 shadow-[var(--shadow-md)] sm:p-6"
          >
            <section className="flex flex-col gap-3">
              <FieldLabel>Scenario</FieldLabel>
              <ScenarioSegmented value={scenario} onChange={setScenario} />
              <p className="text-xs text-[color:var(--muted)]">
                {selectedScenario.tagline} · {selectedScenario.agentName}
              </p>
            </section>

            <section className="flex flex-col gap-3">
              <FieldLabel>Language</FieldLabel>
              <LanguagePicker value={language} onChange={setLanguage} />
            </section>

            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <FieldLabel>
                  <MessageSquareText
                    className="h-3.5 w-3.5 text-[color:var(--muted)]"
                    aria-hidden="true"
                  />
                  {turns.length > 0 ? "Follow-up message" : "Customer query"}
                </FieldLabel>
                {text ? (
                  <button
                    type="button"
                    onClick={() => setText("")}
                    className="text-xs font-semibold text-[color:var(--muted)] hover:text-[color:var(--foreground)]"
                  >
                    Clear
                  </button>
                ) : null}
              </div>
              <textarea
                ref={textareaRef}
                value={text}
                onChange={(event) => setText(event.target.value)}
                rows={4}
                placeholder={
                  turns.length > 0
                    ? "Type a follow-up, or record another voice query."
                    : "Type a short customer query, or record one below."
                }
                className="min-h-28 resize-y rounded-2xl border border-[color:var(--border)] bg-white px-4 py-3 text-[15px] leading-6 text-[color:var(--foreground)] shadow-inner transition placeholder:text-stone-400 hover:border-stone-400 focus:border-[color:var(--accent-teal)] focus:outline-none"
              />
            </section>

            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-3 sm:flex-row">
                <button
                  type="button"
                  onClick={isRecording ? stopRecording : startRecording}
                  disabled={isSubmitting}
                  className={`group inline-flex min-h-12 flex-1 items-center justify-center gap-2.5 rounded-2xl px-4 py-2.5 text-sm font-semibold shadow-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isRecording
                      ? "bg-gradient-to-b from-[#ef4444] to-[#c2410c] text-white shadow-[0_6px_20px_-8px_rgba(220,38,38,0.7)] hover:brightness-105"
                      : "bg-gradient-to-b from-[#0f766e] to-[#115e59] text-white hover:brightness-110"
                  }`}
                >
                  {isRecording ? (
                    <>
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
                  className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-[color:var(--foreground)] px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:brightness-120 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-500"
                >
                  {isSubmitting && submittingSource === "text" ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden="true" />
                  )}
                  Ask
                </button>
              </div>

              {isRecording ? (
                <Waveform stream={streamRef.current} />
              ) : null}

              {isSubmitting ? <ProcessingPill source={submittingSource} /> : null}

              {error ? <StatusPill tone="error">{error}</StatusPill> : null}

              <p className="text-xs leading-5 text-[color:var(--muted)]">
                <span className="font-semibold text-[color:var(--foreground)]">Ask</span>{" "}
                is for text. Voice queries are sent automatically when you stop
                recording.
              </p>
            </div>
          </form>

          <section className="flex h-full flex-col overflow-hidden rounded-3xl border border-[color:var(--border)] bg-[color:var(--card)] shadow-[var(--shadow-md)]">
            <div className="flex items-center justify-between gap-3 border-b border-[color:var(--border)] bg-[color:var(--background-soft)] px-5 py-4">
              <div className="flex min-w-0 flex-col">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[color:var(--muted)]">
                  Conversation
                </p>
                <h2 className="truncate text-[17px] font-semibold">
                  {turns.length === 0
                    ? "Awaiting first turn"
                    : `${turns.length} turn${turns.length === 1 ? "" : "s"}`}
                </h2>
              </div>
              <div className="flex flex-none items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border)] bg-white px-2.5 py-1 text-xs font-semibold text-[color:var(--foreground)]">
                  <Zap className="h-3 w-3 text-[color:var(--accent-teal)]" aria-hidden="true" />
                  {turns.at(-1)?.detectedLanguage || language}
                </span>
                {turns.length > 0 ? (
                  <button
                    type="button"
                    onClick={resetConversation}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--border)] bg-white px-2.5 py-1 text-xs font-semibold text-[color:var(--muted)] transition hover:border-stone-300 hover:text-[color:var(--foreground)]"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Reset
                  </button>
                ) : null}
              </div>
            </div>

            <div
              ref={conversationRef}
              className="flex min-h-[420px] flex-1 flex-col gap-5 overflow-y-auto p-5 lg:max-h-[660px]"
            >
              {turns.length === 0 && !isSubmitting ? (
                <EmptyState
                  scenario={selectedScenario}
                  onPick={applyExample}
                />
              ) : null}

              {turns.map((turn) => (
                <TurnView key={turn.id} turn={turn} />
              ))}

              {isSubmitting ? <AgentTyping source={submittingSource} /> : null}
            </div>
          </section>
        </div>

        <Footer />
      </div>
    </main>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[color:var(--muted)]">
      {children}
    </span>
  );
}

function StatusBadge({ live }: { live: boolean }) {
  const base =
    "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold shadow-sm";
  return live ? (
    <span
      className={`${base} border-[color:var(--accent-teal)]/30 bg-[color:var(--accent-teal-soft)] text-[color:var(--accent-teal)]`}
    >
      <Signal className="h-3.5 w-3.5" aria-hidden="true" />
      Live key
      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
    </span>
  ) : (
    <span className={`${base} border-[color:var(--border)] bg-white text-[color:var(--muted)]`}>
      <Signal className="h-3.5 w-3.5" aria-hidden="true" />
      Mock mode
    </span>
  );
}

function ScenarioSegmented({
  value,
  onChange,
}: {
  value: ScenarioId;
  onChange: (value: ScenarioId) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Scenario"
      className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[color:var(--border)] bg-[color:var(--background-soft)] p-1"
    >
      {SCENARIO_OPTIONS.map((option) => {
        const Icon = scenarioIcon[option.id];
        const active = value === option.id;
        return (
          <button
            key={option.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold transition sm:text-sm ${
              active
                ? "bg-white text-[color:var(--foreground)] shadow-sm ring-1 ring-[color:var(--accent-warm)]/25"
                : "text-[color:var(--muted)] hover:text-[color:var(--foreground)]"
            }`}
          >
            <Icon
              className={`h-3.5 w-3.5 ${
                active ? "text-[color:var(--accent-warm)]" : "text-[color:var(--muted)]"
              }`}
              aria-hidden="true"
            />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function LanguagePicker({
  value,
  onChange,
}: {
  value: LanguageCode;
  onChange: (code: LanguageCode) => void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const selected = LANGUAGE_OPTIONS.find((o) => o.code === value) ?? LANGUAGE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;
    function onClick(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-[color:var(--border)] bg-white px-3 py-2 text-left shadow-sm transition hover:border-stone-400"
      >
        <LanguageGlyph glyph={selected.glyph} size="md" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[15px] font-semibold text-[color:var(--foreground)]">
            {selected.nativeName}
          </span>
          <span className="truncate text-xs text-[color:var(--muted)]">
            {selected.label} · {selected.code}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 flex-none text-[color:var(--muted)] transition ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute left-0 right-0 z-20 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-[color:var(--border)] bg-white p-1.5 shadow-[0_16px_40px_-16px_rgba(20,28,26,0.25)]"
        >
          {LANGUAGE_OPTIONS.map((option) => {
            const active = option.code === value;
            return (
              <button
                key={option.code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(option.code);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition ${
                  active
                    ? "bg-[color:var(--accent-teal-soft)] text-[color:var(--foreground)]"
                    : "hover:bg-stone-50"
                }`}
              >
                <LanguageGlyph glyph={option.glyph} size="sm" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-semibold text-[color:var(--foreground)]">
                    {option.nativeName}
                  </span>
                  <span className="truncate text-[11px] text-[color:var(--muted)]">
                    {option.label} · {option.code}
                  </span>
                </span>
                {active ? (
                  <Check
                    className="h-4 w-4 flex-none text-[color:var(--accent-teal)]"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function LanguageGlyph({
  glyph,
  size,
}: {
  glyph: string;
  size: "sm" | "md";
}) {
  const dim = size === "sm" ? "h-8 w-8 text-[13px]" : "h-10 w-10 text-[15px]";
  return (
    <span
      className={`inline-flex flex-none items-center justify-center rounded-xl bg-gradient-to-br from-[color:var(--accent-warm-soft)] to-[color:var(--accent-teal-soft)] font-semibold text-[color:var(--foreground)] ring-1 ring-inset ring-white ${dim}`}
      aria-hidden="true"
    >
      {glyph}
    </span>
  );
}

function EmptyState({
  scenario,
  onPick,
}: {
  scenario: (typeof SCENARIO_OPTIONS)[number];
  onPick: (prompt: string) => void;
}) {
  return (
    <div className="flex flex-1 flex-col gap-4 rounded-2xl border border-dashed border-[color:var(--border)] bg-[color:var(--background-soft)] p-6">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white text-[color:var(--accent-teal)] shadow-sm ring-1 ring-[color:var(--border)]">
          <Bot className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="flex flex-col">
          <p className="text-sm font-semibold text-[color:var(--foreground)]">
            Start a conversation
          </p>
          <p className="text-xs text-[color:var(--muted)]">
            Try an example, type your own, or record voice.
          </p>
        </div>
      </div>

      <div className="grid gap-2">
        {scenario.examples.map((example) => (
          <button
            key={example}
            type="button"
            onClick={() => onPick(example)}
            className="group flex items-start gap-3 rounded-2xl border border-[color:var(--border)] bg-white px-3.5 py-3 text-left text-sm text-[color:var(--foreground)] transition hover:border-[color:var(--accent-warm)]/40 hover:shadow-sm"
          >
            <Sparkles
              className="mt-0.5 h-4 w-4 flex-none text-[color:var(--accent-warm)] transition group-hover:scale-110"
              aria-hidden="true"
            />
            <span className="flex-1 leading-5">{example}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Waveform({ stream }: { stream: MediaStream | null }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!stream) return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.65;
    source.connect(analyser);

    const data = new Uint8Array(analyser.frequencyBinCount);
    let rafId = 0;

    function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const context = canvas.getContext("2d");
      if (!context) return;

      const dpr = window.devicePixelRatio || 1;
      const cssWidth = canvas.clientWidth;
      const cssHeight = canvas.clientHeight;
      if (canvas.width !== cssWidth * dpr) canvas.width = cssWidth * dpr;
      if (canvas.height !== cssHeight * dpr) canvas.height = cssHeight * dpr;

      analyser.getByteFrequencyData(data);
      context.clearRect(0, 0, canvas.width, canvas.height);

      const barCount = 28;
      const step = Math.floor(data.length / barCount);
      const barWidth = (canvas.width / barCount) * 0.6;
      const gap = (canvas.width / barCount) * 0.4;

      for (let i = 0; i < barCount; i += 1) {
        const v = data[i * step] / 255;
        const h = Math.max(canvas.height * 0.12, v * canvas.height * 0.92);
        const x = i * (barWidth + gap) + gap / 2;
        const y = (canvas.height - h) / 2;

        const gradient = context.createLinearGradient(0, y, 0, y + h);
        gradient.addColorStop(0, "#ef4444");
        gradient.addColorStop(1, "#c2410c");
        context.fillStyle = gradient;

        const radius = Math.min(barWidth, h) / 2;
        roundRect(context, x, y, barWidth, h, radius);
        context.fill();
      }

      rafId = requestAnimationFrame(draw);
    }

    draw();

    return () => {
      cancelAnimationFrame(rafId);
      source.disconnect();
      analyser.disconnect();
      ctx.close().catch(() => {});
    };
  }, [stream]);

  return (
    <div className="flex items-center gap-3 rounded-2xl border border-rose-200 bg-gradient-to-r from-rose-50 to-orange-50 px-3 py-2.5">
      <span className="relative flex h-2.5 w-2.5 flex-none">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-500/60" />
        <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
      </span>
      <canvas ref={canvasRef} className="h-8 flex-1" aria-hidden="true" />
      <span className="text-xs font-semibold text-rose-900">Listening</span>
    </div>
  );
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function ProcessingPill({ source }: { source: "voice" | "text" | null }) {
  const label = source === "voice" ? "Transcribing & replying…" : "Thinking…";
  return (
    <div className="inline-flex w-full items-center gap-2 rounded-2xl border border-[color:var(--accent-teal)]/20 bg-[color:var(--accent-teal-soft)] px-3 py-2 text-sm font-medium text-[color:var(--accent-teal)]">
      <Loader2 className="h-4 w-4 flex-none animate-spin" aria-hidden="true" />
      {label}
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
    <p className={`rounded-2xl border px-3 py-2 text-sm font-medium ${classes}`}>
      {children}
    </p>
  );
}

function AgentTyping({ source }: { source: "voice" | "text" | null }) {
  const labels =
    source === "voice"
      ? ["Transcribing", "Thinking", "Speaking"]
      : ["Thinking", "Composing", "Speaking"];

  return (
    <div className="flex items-start gap-3">
      <div className="flex h-8 w-8 flex-none items-center justify-center rounded-2xl bg-[color:var(--accent-teal-soft)] text-[color:var(--accent-teal)]">
        <Bot className="h-4 w-4" aria-hidden="true" />
      </div>
      <div className="rounded-2xl rounded-tl-md border border-[color:var(--border)] bg-white px-4 py-3">
        <div className="mb-1.5 flex items-center gap-1.5">
          <Dot delay="0ms" />
          <Dot delay="150ms" />
          <Dot delay="300ms" />
        </div>
        <p className="text-xs font-medium text-[color:var(--muted)]">
          {labels.join(" · ")}
        </p>
      </div>
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="h-1.5 w-1.5 animate-bounce rounded-full bg-[color:var(--accent-teal)]"
      style={{ animationDelay: delay }}
    />
  );
}

function TurnView({ turn }: { turn: Turn }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start justify-end gap-3">
        <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-gradient-to-br from-[color:var(--accent-warm)] to-[#9a3412] px-4 py-2.5 text-white shadow-[0_4px_14px_-6px_rgba(194,65,12,0.45)]">
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/80">
            You
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-medium">
              {turn.source === "voice" ? (
                <>
                  <Mic className="h-2.5 w-2.5" aria-hidden="true" />
                  Voice
                </>
              ) : (
                <>
                  <MessageSquareText className="h-2.5 w-2.5" aria-hidden="true" />
                  Text
                </>
              )}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[15px] leading-6">{turn.userText}</p>
        </div>
      </div>

      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 flex-none items-center justify-center rounded-2xl bg-[color:var(--accent-teal-soft)] text-[color:var(--accent-teal)]">
          <Bot className="h-4 w-4" aria-hidden="true" />
        </div>
        <div className="max-w-[85%] flex-1 rounded-2xl rounded-tl-md border border-[color:var(--border)] bg-white px-4 py-3 shadow-sm">
          <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--muted)]">
            <span>Agent</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[color:var(--background-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[color:var(--muted)]">
              {turn.detectedLanguage || "—"}
            </span>
          </div>
          <p className="whitespace-pre-wrap text-[15px] leading-6 text-[color:var(--foreground)]">
            {turn.reply}
          </p>

          {turn.audioUrl ? (
            <div className="mt-3 rounded-2xl border border-[color:var(--accent-teal)]/20 bg-[color:var(--accent-teal-soft)]/60 p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[color:var(--accent-teal)]">
                <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                Speech
              </div>
              <audio className="w-full" controls src={turn.audioUrl}>
                <track kind="captions" />
              </audio>
            </div>
          ) : null}

          {turn.warnings.length > 0 ? (
            <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {turn.warnings.join(" ")}
            </div>
          ) : null}

          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
            <RequestIdChip label="STT" value={turn.requestIds.stt} />
            <RequestIdChip label="Chat" value={turn.requestIds.chat} />
            <RequestIdChip label="TTS" value={turn.requestIds.tts} />
          </div>
        </div>
      </div>
    </div>
  );
}

function RequestIdChip({ label, value }: { label: string; value: string | null }) {
  const [copied, setCopied] = useState(false);
  const display = useMemo(() => {
    if (!value) return "n/a";
    if (value.length <= 14) return value;
    return `${value.slice(0, 8)}…${value.slice(-4)}`;
  }, [value]);

  async function copy() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1400);
    } catch {
      // best-effort
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      disabled={!value}
      className={`inline-flex items-center gap-1 rounded-full border border-[color:var(--border)] bg-white px-1.5 py-0.5 font-mono transition ${
        value
          ? "cursor-pointer text-[color:var(--muted)] hover:border-[color:var(--accent-teal)]/40 hover:text-[color:var(--foreground)]"
          : "cursor-default text-stone-400"
      }`}
      title={value ? "Copy request ID" : undefined}
    >
      <span className="font-semibold text-[color:var(--foreground)]">{label}</span>
      <span>{display}</span>
      {value ? (
        copied ? (
          <Check
            className="h-3 w-3 text-[color:var(--accent-teal)]"
            aria-hidden="true"
          />
        ) : (
          <Copy className="h-3 w-3 opacity-60" aria-hidden="true" />
        )
      ) : null}
    </button>
  );
}

function Footer() {
  return (
    <footer className="flex flex-col items-center gap-1 border-t border-[color:var(--border)] pt-6 text-xs text-[color:var(--muted)] sm:flex-row sm:justify-between">
      <span>
        Built with{" "}
        <a
          href="https://sarvam.ai"
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-[color:var(--foreground)] hover:underline"
        >
          Sarvam AI
        </a>{" "}
        speech and chat APIs.
      </span>
      <a
        href="https://github.com/iamarunbrahma/sarvam-voice-desk"
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1 font-semibold text-[color:var(--foreground)] hover:underline"
      >
        View source
        <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </footer>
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
