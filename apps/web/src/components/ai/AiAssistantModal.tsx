"use client";

import { AudioLines, Mic, MicOff } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AiAssistantActionOutcome,
  AiAssistantDraftAssignment,
  AiChatWarningLevel,
} from "@smartcampus/contracts";
import { sendAiAssistantMessage } from "../../lib/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import { GeminiLiveOverlay } from "./GeminiLiveOverlay";
import { useGeminiLiveSession } from "./useGeminiLiveSession";
import { useVoiceInput } from "./useVoiceInput";

export interface AiAssistantOpenDetail {
  readonly mode?: "general" | "assignment_builder";
  readonly classId?: string;
  readonly starterPrompt?: string;
  readonly startLive?: boolean;
  readonly onApplyDraft?: (draft: AiAssistantDraftAssignment) => void;
}

interface ChatTurn {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly action?: AiAssistantActionOutcome;
}

let pendingApplyHandler: ((draft: AiAssistantDraftAssignment) => void) | null = null;

export function openAiAssistant(detail: AiAssistantOpenDetail = {}): void {
  pendingApplyHandler = detail.onApplyDraft ?? null;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("sc-ai-chat-open", { detail }));
  }
}

export function AiAssistantModal({
  open,
  onOpenChange,
  mode,
  classId,
  starterPrompt,
  startLive = false,
}: {
  readonly open: boolean;
  readonly onOpenChange: (next: boolean) => void;
  readonly mode: "general" | "assignment_builder";
  readonly classId?: string;
  readonly starterPrompt?: string;
  readonly startLive?: boolean;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [warningLevel, setWarningLevel] = useState<AiChatWarningLevel>("none");
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveOpen, setLiveOpen] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const turnsRef = useRef<ChatTurn[]>([]);
  const inputRef = useRef("");
  const baseDraftRef = useRef("");
  const autoLiveStartedRef = useRef(false);

  turnsRef.current = turns;
  inputRef.current = input;

  const handleRateLimited = useCallback((message: string) => {
    setBlocked(true);
    setWarningLevel("100");
    setWarningMessage(message);
  }, []);

  const getHistory = useCallback(
    () => turnsRef.current.slice(-8).map((t) => ({ role: t.role, content: t.text })),
    [],
  );

  const handleLiveTurn = useCallback(
    (
      userText: string,
      assistantText: string,
      meta: {
        action: AiAssistantActionOutcome;
        warningLevel: AiChatWarningLevel;
        warningMessage: string | null;
      },
    ) => {
      const now = Date.now();
      setTurns((prev) => [
        ...prev,
        { id: `u-live-${now}`, role: "user", text: userText },
        { id: `a-live-${now + 1}`, role: "assistant", text: assistantText, action: meta.action },
      ]);
      if (meta.warningLevel !== "none" && meta.warningMessage) {
        setWarningLevel(meta.warningLevel);
        setWarningMessage(meta.warningMessage);
      }
    },
    [],
  );

  const live = useGeminiLiveSession({
    mode,
    ...(classId ? { classId } : {}),
    getHistory,
    onTurn: handleLiveTurn,
    onRateLimited: handleRateLimited,
  });

  const handleVoiceTranscript = useCallback((transcript: string, isFinal: boolean) => {
    const cleaned = transcript.trim();
    if (!cleaned) return;
    const prefix = baseDraftRef.current.trim();
    const combined = prefix ? `${prefix} ${cleaned}` : cleaned;
    setInput(combined);
    if (isFinal) {
      baseDraftRef.current = combined;
    }
  }, []);

  const voiceInput = useVoiceInput({
    onTranscript: handleVoiceTranscript,
    onError: (msg) => setError(msg),
  });

  const stopLiveSession = live.stop;
  const startLiveSession = live.start;
  const stopVoiceInput = voiceInput.stop;

  const openLiveMode = useCallback(() => {
    if (blocked) return;
    stopVoiceInput();
    voiceInput.clearError();
    setError(null);
    setLiveOpen(true);
    startLiveSession();
  }, [blocked, startLiveSession, stopVoiceInput, voiceInput]);

  const closeLiveMode = useCallback(() => {
    stopLiveSession();
    setLiveOpen(false);
    onOpenChange(true);
  }, [onOpenChange, stopLiveSession]);

  const expandFromLive = useCallback(() => {
    stopLiveSession();
    setLiveOpen(false);
    onOpenChange(true);
  }, [onOpenChange, stopLiveSession]);

  // Stop voice dictation & live conversation whenever modal closes or hits quota limit
  useEffect(() => {
    if (!open) {
      autoLiveStartedRef.current = false;
      stopVoiceInput();
      stopLiveSession();
      setLiveOpen(false);
      return;
    }
    if (startLive && !autoLiveStartedRef.current && !blocked) {
      autoLiveStartedRef.current = true;
      setLiveOpen(true);
      startLiveSession();
    }
  }, [open, startLive, blocked, stopVoiceInput, stopLiveSession, startLiveSession]);

  // Allow Escape to close the floating Live pod back to the chat window
  useEffect(() => {
    if (!liveOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        expandFromLive();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [liveOpen, expandFromLive]);

  useEffect(() => {
    if (blocked) {
      stopVoiceInput();
    }
  }, [blocked, stopVoiceInput]);

  useEffect(() => {
    if (open && starterPrompt && turns.length === 0) {
      setInput(starterPrompt);
    }
  }, [open, starterPrompt, turns.length]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, busy, liveOpen]);

  function handleToggleVoiceInput() {
    if (busy || blocked) return;
    setError(null);
    voiceInput.clearError();
    if (!voiceInput.listening) {
      baseDraftRef.current = inputRef.current;
    }
    voiceInput.toggle();
  }

  function handleOrbTap() {
    if (live.state === "speaking" || live.state === "thinking") {
      live.interruptAndListen();
    } else if (live.state === "paused") {
      live.toggleMute();
    } else if (live.state === "idle" || live.state === "error") {
      live.start();
    }
  }

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy || blocked) return;

    if (voiceInput.listening) {
      stopVoiceInput();
    }
    baseDraftRef.current = "";

    const userTurn: ChatTurn = { id: `u-${Date.now()}`, role: "user", text: trimmed };
    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    setInput("");
    setError(null);
    setBusy(true);

    const res = await sendAiAssistantMessage({
      message: trimmed,
      mode,
      ...(classId ? { classId } : {}),
      history: turns.slice(-8).map((t) => ({ role: t.role, content: t.text })),
    });
    setBusy(false);

    if (!res.ok) {
      if (res.error.code === "RATE_LIMITED") {
        handleRateLimited(res.error.message);
      } else {
        setError(res.error.message);
      }
      return;
    }

    if (res.data.warningLevel !== "none" && res.data.warningMessage) {
      setWarningLevel(res.data.warningLevel);
      setWarningMessage(res.data.warningMessage);
    }

    const assistantTurn: ChatTurn = {
      id: `a-${Date.now()}`,
      role: "assistant",
      text: res.data.reply,
      action: res.data.action,
    };
    setTurns((prev) => [...prev, assistantTurn]);

    if (res.data.action.executed && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("sc-workspace-refresh"));
    }
  }

  const floatingLivePod =
    open && liveOpen && typeof document !== "undefined"
      ? createPortal(
          <div className="sc-live-pod-float" role="region" aria-label="CampusArc AI Live Pod">
            <GeminiLiveOverlay
              state={live.state}
              muted={live.muted}
              speakerEnabled={live.speakerEnabled}
              captionsEnabled={live.captionsEnabled}
              level={live.level}
              bands={live.bands}
              liveUserTranscript={live.liveUserTranscript}
              liveAiText={live.liveAiText}
              error={live.error}
              onToggleMute={live.toggleMute}
              onToggleSpeaker={live.toggleSpeaker}
              onToggleCaptions={live.toggleCaptions}
              onOrbTap={handleOrbTap}
              onExpand={expandFromLive}
              onEnd={closeLiveMode}
            />
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <Dialog
        open={open && !liveOpen}
        onOpenChange={(next) => {
          if (!next) {
            stopVoiceInput();
            stopLiveSession();
            setLiveOpen(false);
          }
          onOpenChange(next);
        }}
      >
        <DialogContent>
        <div className="row flex-wrap items-center justify-between gap-2">
          <div className="row items-center gap-2">
            <DialogTitle className="card__title m-0">SmartCampus AI</DialogTitle>
            {mode === "assignment_builder" && (
              <span className="badge badge--ok text-[0.7rem]">Assignment Builder</span>
            )}
          </div>
          <div className="row items-center gap-1.5">
            <button
              type="button"
              className="sc-live-trigger-btn"
              aria-label={liveOpen ? "End Live conversation" : "Start Live conversation"}
              aria-pressed={liveOpen}
              disabled={blocked}
              onClick={liveOpen ? closeLiveMode : openLiveMode}
            >
              <AudioLines className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{liveOpen ? "Live On" : "Live"}</span>
            </button>
            <button
              type="button"
              className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
              onClick={() => onOpenChange(false)}
            >
              Close
            </button>
          </div>
        </div>
        <DialogDescription className="muted m-0 text-xs">
          {mode === "assignment_builder"
            ? "Describe the topic, difficulty, or due date. AI acts within your class permissions."
            : "Chat freely, tap Live for the compact voice pod, or use the mic to dictate."}
        </DialogDescription>

        {/* Warning banner ONLY shown at 50%, 90%, or 100% blocked (limits hidden before 50%) */}
        {warningLevel !== "none" && warningMessage && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs font-medium text-[var(--text)] ${
              warningLevel === "100"
                ? "border-rose-500/60 bg-rose-500/15"
                : warningLevel === "90"
                  ? "border-amber-500/60 bg-amber-500/15"
                  : "border-sky-400/50 bg-sky-500/10"
            }`}
          >
            {warningMessage}
          </div>
        )}

        {error && <div className="sc-alert sc-alert--error">{error}</div>}

        <div
          ref={scrollRef}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-label="Conversation history"
          className="stack gap-2.5 overflow-y-auto rounded-xl border border-[var(--border)] p-3"
          style={{ minHeight: "240px", maxHeight: "50vh" }}
        >
          {turns.length === 0 ? (
            <div className="muted py-6 text-center text-xs">
              {mode === "assignment_builder"
                ? 'Example: "Create a 5-question assignment on Binary Search Trees due Friday"'
                : 'Examples: "Create a class called AI Lab", "Create an event Algorithm Workshop tomorrow at 2 PM", or "Summarize my upcoming assignments"'}
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`stack gap-1.5 rounded-xl px-3 py-2 text-sm ${
                  turn.role === "user"
                    ? "ml-3 sm:ml-6 bg-indigo-500/15 border border-indigo-400/30"
                    : "mr-3 sm:mr-6 bg-[var(--surface-muted,rgba(15,23,42,0.45))] border border-[var(--border)]"
                }`}
              >
                <div className="text-xs font-bold opacity-80">
                  {turn.role === "user" ? "You" : "SmartCampus AI"}
                </div>
                <div className="whitespace-pre-wrap break-words leading-relaxed">{turn.text}</div>

                {turn.action && turn.action.kind === "permission_denied" && (
                  <div className="rounded-lg border border-amber-500/45 bg-amber-500/10 px-2.5 py-1.5 text-xs">
                    {turn.action.summary}
                  </div>
                )}

                {turn.action && turn.action.executed && (
                  <div className="rounded-lg border border-emerald-500/45 bg-emerald-500/10 px-2.5 py-1.5 text-xs">
                    {turn.action.summary}
                  </div>
                )}

                {turn.action?.draftAssignment && (
                  <div className="stack gap-1.5 rounded-lg border border-teal-400/40 bg-teal-500/10 p-2.5 text-xs">
                    <strong>Draft: {turn.action.draftAssignment.title}</strong>
                    {turn.action.draftAssignment.subjectLabel && (
                      <span className="muted">
                        Subject: {turn.action.draftAssignment.subjectLabel}
                      </span>
                    )}
                    <span className="muted">
                      Due: {new Date(turn.action.draftAssignment.dueAt).toLocaleString()}
                    </span>
                    <p className="m-0 line-clamp-3">{turn.action.draftAssignment.description}</p>
                    {pendingApplyHandler && (
                      <div className="row pt-1">
                        <button
                          type="button"
                          className="btn sc-btn-primary !min-h-7 !px-2.5 !py-1 text-xs"
                          onClick={() => {
                            const draft = turn.action!.draftAssignment!;
                            pendingApplyHandler?.(draft);
                            onOpenChange(false);
                          }}
                        >
                          Use in Give Assignment
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
          {busy && (
            <div className="muted row items-center gap-2 text-xs">
              <span className="sc-btn-spinner" aria-hidden="true" />
              Analyzing…
            </div>
          )}
        </div>

        {voiceInput.listening && !liveOpen && (
          <div
            role="status"
            aria-live="polite"
            className="muted row items-center gap-2 px-1 text-xs"
          >
            <span className="sc-live-trigger-dot" aria-hidden="true" />
            <span>
              Listening{voiceInput.interimTranscript ? `: “${voiceInput.interimTranscript}”` : "…"}
            </span>
          </div>
        )}

        <form className="row items-center gap-2" onSubmit={(e) => void handleSend(e)}>
          <input
            type="text"
            className="input sc-input flex-1 min-w-0"
            aria-label="Message SmartCampus AI"
            placeholder={
              blocked
                ? "AI limit reached (100%) — chat paused"
                : voiceInput.listening
                  ? "Listening — speak now…"
                  : mode === "assignment_builder"
                    ? "Ask AI to draft or refine your assignment..."
                    : "Ask SmartCampus AI anything..."
            }
            disabled={busy || blocked}
            value={input}
            onChange={(e) => {
              const nextVal = e.target.value;
              setInput(nextVal);
              if (!voiceInput.listening) {
                baseDraftRef.current = nextVal;
              }
            }}
          />
          <button
            type="button"
            className="sc-mic-btn shrink-0"
            data-listening={voiceInput.listening ? "true" : "false"}
            aria-pressed={voiceInput.listening}
            aria-label={voiceInput.listening ? "Stop voice input" : "Start voice input"}
            title={
              voiceInput.supported
                ? voiceInput.listening
                  ? "Stop voice input"
                  : "Voice-to-text input"
                : "Voice input is not supported in this browser"
            }
            disabled={busy || blocked}
            onClick={handleToggleVoiceInput}
          >
            {voiceInput.listening ? (
              <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>
          <button
            type="submit"
            className="btn sc-btn-primary shrink-0"
            disabled={busy || blocked || !input.trim()}
          >
            {busy ? "Analyzing…" : "Send"}
          </button>
        </form>
      </DialogContent>
      </Dialog>
      {floatingLivePod}
    </>
  );
}
