"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  fetchAssistantQuota,
  fetchCurrentUser,
  sendAssistantMessage,
  uploadAcademicFile,
  type AssistantChatResponse,
  type AssistantTokenQuota,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { LazySceneHost } from "../../components/three/LazySceneHost";

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  modelUsed?: string;
  actionPerformed?: AssistantChatResponse["actionPerformed"];
}

const STARTER_PROMPTS = [
  "Explain how Campus file organization & approvals work",
  "Remind me tomorrow to revise Module 2",
  "Show my upcoming events and timetable",
] as const;

export default function AssistantPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [attachedFileId, setAttachedFileId] = useState<string | undefined>(undefined);
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [tokenQuota, setTokenQuota] = useState<AssistantTokenQuota | null>(null);
  const [error, setError] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    void Promise.all([fetchCurrentUser(), fetchAssistantQuota()]).then(([userRes, quotaRes]) => {
      if (userRes.ok) setUser(userRes.data.user);
      if (quotaRes.ok) setTokenQuota(quotaRes.data.quota);
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns, busy]);

  if (loading) return <LoadingScreen message="Loading SmartCampus AI Bot..." />;

  if (!user) {
    return (
      <div className="card stack">
        <h1 className="page-title">SmartCampus AI Assistant</h1>
        <p className="muted">
          Use the Sign In button in the top-right corner to chat with your role-aware SmartCampus AI
          Bot.
        </p>
      </div>
    );
  }

  async function handleFileAttach(file: File | null) {
    if (!file) return;
    setError(null);
    setBusy(true);
    const up = await uploadAcademicFile(file);
    setBusy(false);
    if (!up.ok) {
      setError(up.error.message);
      return;
    }
    setAttachedFileId(up.data.file.id);
    setAttachedFileName(up.data.file.originalName);
    setTurns((prev) => [
      ...prev,
      {
        role: "assistant",
        text: `Uploaded & analyzed "${up.data.file.originalName}" (Outcome: ${up.data.outcome}, Module: ${up.data.file.moduleName ?? "Auto-detected"}). Ask me anything about this file!`,
      },
    ]);
  }

  async function submitMessage(rawText: string) {
    const message = rawText.trim();
    if (!message || busy) return;
    setInput("");
    setError(null);
    setTurns((prev) => [...prev, { role: "user", text: message }]);
    setBusy(true);
    const res = await sendAssistantMessage({
      message,
      fileId: attachedFileId,
      history: turns.slice(-8).map((t) => ({ role: t.role, text: t.text })),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    if (res.data.tokenUsage) {
      setTokenQuota(res.data.tokenUsage);
    }
    setTurns((prev) => [
      ...prev,
      {
        role: "assistant",
        text: res.data.reply,
        modelUsed: res.data.modelUsed,
        actionPerformed: res.data.actionPerformed,
      },
    ]);
  }

  function handleSend(e: FormEvent) {
    e.preventDefault();
    void submitMessage(input);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submitMessage(input);
    }
  }

  return (
    <div
      className="stack"
      style={{
        maxWidth: "860px",
        margin: "0 auto",
        minHeight: "calc(100vh - 150px)",
        display: "flex",
        flexDirection: "column",
        gap: "0.75rem",
      }}
    >
      {/* Compact AI Chat Header */}
      <header
        className="card row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          padding: "0.75rem 1rem",
          gap: "0.75rem",
        }}
      >
        <div className="row" style={{ alignItems: "center", gap: "0.75rem" }}>
          <LazySceneHost
            scene="assistant"
            state={busy ? "thinking" : "idle"}
            compact
            style={{ width: "44px", height: "44px", flexShrink: 0, borderRadius: "999px" }}
          />
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.1rem" }}>
              SmartCampus AI
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
              Ask about syllabus, notes, events, or reminders
            </p>
          </div>
        </div>
        <div className="row" style={{ alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          {tokenQuota ? (
            <span
              className={`badge ${tokenQuota.remaining > 0 ? "badge--ok" : "badge--rejected"}`}
              title={`Resets at ${new Date(tokenQuota.resetAt).toLocaleString()}`}
            >
              Tokens: {tokenQuota.remaining.toLocaleString()} / {tokenQuota.limit.toLocaleString()}{" "}
              left
            </span>
          ) : null}
          {turns.length > 0 ? (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setTurns([]);
                setError(null);
              }}
            >
              New chat
            </button>
          ) : null}
        </div>
      </header>

      {error ? <div className="alert alert--error">{error}</div> : null}

      {/* Scrollable Chat Thread */}
      <section
        className="card stack"
        aria-label="Conversation"
        style={{
          flex: 1,
          minHeight: "340px",
          maxHeight: "calc(100vh - 340px)",
          overflowY: "auto",
          padding: "1rem",
          gap: "0.75rem",
        }}
      >
        {turns.length === 0 ? (
          <div
            className="stack"
            style={{
              margin: "auto",
              textAlign: "center",
              maxWidth: "540px",
              alignItems: "center",
              padding: "1.5rem 0.5rem",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "1.25rem" }}>How can I help you today?</h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
              Upload a PDF or ask a question below. Try one of these examples:
            </p>
            <div className="row" style={{ justifyContent: "center", flexWrap: "wrap", gap: "8px" }}>
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="btn btn--secondary"
                  style={{ fontSize: "0.84rem" }}
                  onClick={() => void submitMessage(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((t, idx) => (
            <div
              key={idx}
              className="list-item sc-chat-bubble"
              style={{
                alignSelf: t.role === "user" ? "flex-end" : "flex-start",
                maxWidth: "82%",
                background:
                  t.role === "user" ? "rgba(13, 148, 136, 0.14)" : "rgba(15, 23, 42, 0.04)",
              }}
            >
              <div
                style={{ fontSize: "11px", fontWeight: 700, opacity: 0.72, marginBottom: "2px" }}
              >
                {t.role === "user"
                  ? "You"
                  : `SmartCampus AI${t.modelUsed ? ` · ${t.modelUsed}` : ""}`}
              </div>
              <div style={{ whiteSpace: "pre-wrap", fontSize: "14px", lineHeight: 1.5 }}>
                {t.text}
              </div>
              {t.actionPerformed ? (
                <div className="badge badge--ok" style={{ marginTop: "6px" }}>
                  {t.actionPerformed.kind.toUpperCase()} CREATED: {t.actionPerformed.title}
                </div>
              ) : null}
            </div>
          ))
        )}
        {busy ? (
          <div className="list-item sc-chat-bubble" style={{ alignSelf: "flex-start" }}>
            <div className="sc-typing-dots" aria-label="Thinking">
              <span />
              <span />
              <span />
            </div>
          </div>
        ) : null}
        <div ref={threadEndRef} />
      </section>

      {/* Composer Dock: Upload Button ABOVE Message Box */}
      <form
        className="card stack"
        onSubmit={handleSend}
        style={{ padding: "0.75rem 1rem", gap: "0.6rem" }}
      >
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
        >
          <div className="row" style={{ alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
            <label
              className="btn btn--secondary"
              style={{ cursor: busy ? "not-allowed" : "pointer", fontSize: "0.85rem" }}
            >
              + Upload File
              <input
                type="file"
                aria-label="Upload PDF or file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                style={{ display: "none" }}
                disabled={busy}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  void handleFileAttach(file);
                }}
              />
            </label>
            {attachedFileName ? (
              <span className="badge badge--ok row" style={{ gap: "6px", alignItems: "center" }}>
                <span>{attachedFileName}</span>
                <button
                  type="button"
                  aria-label="Remove attached file"
                  onClick={() => {
                    setAttachedFileId(undefined);
                    setAttachedFileName(null);
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    color: "inherit",
                    fontWeight: 700,
                    padding: 0,
                  }}
                >
                  ×
                </button>
              </span>
            ) : null}
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Enter to send · Shift+Enter for new line
          </span>
        </div>

        <div className="row" style={{ gap: "10px", alignItems: "flex-end" }}>
          <textarea
            className="input sc-input"
            rows={2}
            placeholder="Message SmartCampus AI..."
            aria-label="Message SmartCampus AI"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={busy}
            style={{ flex: 1, resize: "vertical", minHeight: "48px" }}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !input.trim()}>
            {busy ? "Thinking..." : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
