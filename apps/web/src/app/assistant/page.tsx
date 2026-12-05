"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  sendAssistantMessage,
  uploadAcademicFile,
  type AssistantChatResponse,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { LazySceneHost } from "../../components/three/LazySceneHost";

interface ChatTurn {
  role: "user" | "assistant";
  text: string;
  actionPerformed?: AssistantChatResponse["actionPerformed"];
}

export default function AssistantPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [attachedFileId, setAttachedFileId] = useState<string | undefined>(undefined);
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetchCurrentUser().then((res) => {
      if (res.ok) setUser(res.data.user);
      setLoading(false);
    });
  }, []);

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

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const message = input.trim();
    setInput("");
    setError(null);
    setTurns((prev) => [...prev, { role: "user", text: message }]);
    setBusy(true);
    const res = await sendAssistantMessage({ message, fileId: attachedFileId });
    setBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setTurns((prev) => [
      ...prev,
      {
        role: "assistant",
        text: res.data.reply,
        actionPerformed: res.data.actionPerformed,
      },
    ]);
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center", gap: "1rem" }}
        >
          <div className="row" style={{ alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            <LazySceneHost
              scene="assistant"
              state={busy ? "thinking" : "idle"}
              compact
              style={{ width: "160px", height: "160px", flexShrink: 0, borderRadius: "999px" }}
            />
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>
                SmartCampus AI Bot
              </h1>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Role-aware assistant. Upload PDFs/notes, ask syllabus questions, or type &ldquo;Set
                an event on 2026-12-10 for Internal Exam&rdquo;.
              </p>
            </div>
          </div>
          <label className="btn" style={{ cursor: "pointer" }}>
            {attachedFileName ? `Attached: ${attachedFileName}` : "+ Upload PDF / File"}
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              style={{ display: "none" }}
              onChange={(e) => void handleFileAttach(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        {error ? <div className="alert alert--error">{error}</div> : null}

        <div
          className="stack"
          style={{
            minHeight: "320px",
            maxHeight: "480px",
            overflowY: "auto",
            padding: "12px",
            borderRadius: "12px",
            background: "rgba(15, 23, 42, 0.04)",
          }}
        >
          {turns.length === 0 ? (
            <div className="muted" style={{ fontSize: "14px" }}>
              Try asking:
              <ul>
                <li>&ldquo;Summarize my uploaded Maths Module One PDF&rdquo;</li>
                <li>&ldquo;Set an event on 2026-12-15 for Semester Lab Viva&rdquo;</li>
                <li>&ldquo;Remind me tomorrow to revise Module 2&rdquo;</li>
              </ul>
            </div>
          ) : (
            turns.map((t, idx) => (
              <div
                key={idx}
                className="list-item sc-chat-bubble"
                style={{
                  alignSelf: t.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  background: t.role === "user" ? "rgba(79, 70, 229, 0.1)" : undefined,
                }}
              >
                <div style={{ fontSize: "11px", fontWeight: 700, opacity: 0.7 }}>
                  {t.role === "user" ? "You" : "SmartCampus AI"}
                </div>
                <div style={{ whiteSpace: "pre-wrap", fontSize: "14px" }}>{t.text}</div>
                {t.actionPerformed ? (
                  <div className="badge badge--ok" style={{ marginTop: "6px" }}>
                    {t.actionPerformed.kind.toUpperCase()} CREATED: {t.actionPerformed.title}
                  </div>
                ) : null}
              </div>
            ))
          )}
          {busy && (
            <div className="list-item sc-chat-bubble" style={{ alignSelf: "flex-start" }}>
              <div className="sc-typing-dots" aria-label="Thinking">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
        </div>

        <form className="row" style={{ gap: "10px" }} onSubmit={handleSend}>
          <input
            className="input sc-input"
            placeholder="Ask a question, or say 'Set an event on 2026-12-10 for ...'"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !input.trim()}>
            {busy ? "Thinking..." : "Send"}
          </button>
        </form>
      </section>
    </div>
  );
}
