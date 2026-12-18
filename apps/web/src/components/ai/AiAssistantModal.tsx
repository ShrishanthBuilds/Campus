"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type {
  AiAssistantActionOutcome,
  AiAssistantDraftAssignment,
  AiChatWarningLevel,
} from "@smartcampus/contracts";
import { sendAiAssistantMessage } from "../../lib/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

export interface AiAssistantOpenDetail {
  readonly mode?: "general" | "assignment_builder";
  readonly classId?: string;
  readonly starterPrompt?: string;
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
}: {
  readonly open: boolean;
  readonly onOpenChange: (next: boolean) => void;
  readonly mode: "general" | "assignment_builder";
  readonly classId?: string;
  readonly starterPrompt?: string;
}) {
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [warningLevel, setWarningLevel] = useState<AiChatWarningLevel>("none");
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open && starterPrompt && turns.length === 0) {
      setInput(starterPrompt);
    }
  }, [open, starterPrompt, turns.length]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns, busy]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || busy || blocked) return;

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
        setBlocked(true);
        setWarningLevel("100");
        setWarningMessage(res.error.message);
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="row items-center justify-between gap-2">
          <div className="row items-center gap-2">
            <DialogTitle className="card__title m-0">SmartCampus AI</DialogTitle>
            {mode === "assignment_builder" && (
              <span className="badge badge--ok text-[0.7rem]">Assignment Builder</span>
            )}
          </div>
          <button
            type="button"
            className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
            onClick={() => onOpenChange(false)}
          >
            Close
          </button>
        </div>
        <DialogDescription className="muted m-0 text-xs">
          {mode === "assignment_builder"
            ? "Describe the topic, difficulty, or due date. AI acts within your class permissions."
            : "Chat freely, draft assignments, check schedules, or trigger permitted class actions (like creating an event)."}
        </DialogDescription>

        {/* Warning banner ONLY shown at 50%, 90%, or 100% blocked (limits hidden before 50%) */}
        {warningLevel !== "none" && warningMessage && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-xs font-medium ${
              warningLevel === "100"
                ? "border-rose-500/60 bg-rose-500/15 text-rose-200"
                : warningLevel === "90"
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                  : "border-sky-400/50 bg-sky-500/10 text-sky-200"
            }`}
          >
            {warningMessage}
          </div>
        )}

        {error && <div className="sc-alert sc-alert--error">{error}</div>}

        <div
          ref={scrollRef}
          className="stack gap-2.5 overflow-y-auto rounded-xl border border-[var(--border)] p-3"
          style={{ minHeight: "240px", maxHeight: "50vh" }}
        >
          {turns.length === 0 ? (
            <div className="muted py-6 text-center text-xs">
              {mode === "assignment_builder"
                ? 'Example: "Create a 5-question assignment on Binary Search Trees due Friday"'
                : 'Examples: "Create an event Algorithm Workshop in AIML Sem 3 tomorrow at 2 PM" or "Summarize my upcoming assignments"'}
            </div>
          ) : (
            turns.map((turn) => (
              <div
                key={turn.id}
                className={`stack gap-1.5 rounded-xl px-3 py-2 text-sm ${
                  turn.role === "user"
                    ? "ml-6 bg-indigo-500/15 border border-indigo-400/30"
                    : "mr-6 bg-[var(--surface-muted,rgba(15,23,42,0.45))] border border-[var(--border)]"
                }`}
              >
                <div className="text-xs font-bold opacity-75">
                  {turn.role === "user" ? "You" : "SmartCampus AI"}
                </div>
                <div className="whitespace-pre-wrap leading-relaxed">{turn.text}</div>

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

        <form className="row items-center gap-2" onSubmit={(e) => void handleSend(e)}>
          <input
            type="text"
            className="input sc-input flex-1"
            aria-label="Message SmartCampus AI"
            placeholder={
              blocked
                ? "AI limit reached (100%) — chat paused"
                : mode === "assignment_builder"
                  ? "Ask AI to draft or refine your assignment..."
                  : "Ask SmartCampus AI anything..."
            }
            disabled={busy || blocked}
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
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
  );
}
