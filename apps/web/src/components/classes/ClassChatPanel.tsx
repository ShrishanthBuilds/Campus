"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ClassMessageDto, ClassRoomDto } from "@smartcampus/contracts";

export interface ChatAttachmentDraft {
  readonly name: string;
  readonly url: string;
  readonly type: string;
}

export function ClassChatPanel({
  selectedClass,
  currentUserId,
  messages,
  loadingMessages,
  canSendMessages,
  canAttachInChat,
  sendingMsg,
  onSendMessage,
  onError,
}: {
  readonly selectedClass: ClassRoomDto;
  readonly currentUserId: string;
  readonly messages: readonly ClassMessageDto[];
  readonly loadingMessages: boolean;
  readonly canSendMessages: boolean;
  readonly canAttachInChat: boolean;
  readonly sendingMsg: boolean;
  readonly onSendMessage: (
    body: string,
    attachment: ChatAttachmentDraft | null,
  ) => Promise<boolean>;
  readonly onError: (message: string) => void;
}) {
  const [draftText, setDraftText] = useState("");
  const [showComposerMenu, setShowComposerMenu] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<ChatAttachmentDraft | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const box = messagesScrollRef.current;
      if (box) {
        box.scrollTop = box.scrollHeight;
      }
    }, 50);
    return () => window.clearTimeout(timer);
  }, [messages.length, selectedClass.id]);

  async function handleAttachFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 900 * 1024) {
      onError("Chat attachments must be 900 KB or smaller. Use Notes for large PDFs.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPendingAttachment({
        name: file.name,
        url: String(reader.result),
        type: file.type.startsWith("image/") ? "image" : "file",
      });
      setShowComposerMenu(false);
    };
    reader.readAsDataURL(file);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const bodyText =
      draftText.trim() || (pendingAttachment ? `Shared ${pendingAttachment.name}` : "");
    if (!bodyText) return;
    const ok = await onSendMessage(bodyText, pendingAttachment);
    if (ok) {
      setDraftText("");
      setPendingAttachment(null);
      setShowComposerMenu(false);
    }
  }

  return (
    <>
      <div
        ref={messagesScrollRef}
        className="stack"
        style={{
          flex: 1,
          overflowY: "auto",
          maxHeight: "52vh",
          gap: "10px",
          paddingRight: "4px",
        }}
      >
        {loadingMessages ? (
          <p className="muted">Loading class messages…</p>
        ) : messages.length === 0 ? (
          <div className="list-item" style={{ textAlign: "center", padding: "32px 16px" }}>
            <strong>Welcome to {selectedClass.name}</strong>
            <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.86rem" }}>
              {selectedClass.description ||
                "Send announcements, notes, and class discussions right here."}
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === currentUserId;
            return (
              <div
                key={msg.id}
                style={{
                  alignSelf: isMine ? "flex-end" : "flex-start",
                  maxWidth: "78%",
                  padding: "10px 13px",
                  borderRadius: isMine ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                  background: isMine ? "rgba(14, 165, 233, 0.22)" : "rgba(255, 255, 255, 0.06)",
                  border: "1px solid var(--border)",
                }}
              >
                <div
                  className="row"
                  style={{ gap: "6px", alignItems: "center", marginBottom: "4px" }}
                >
                  <strong style={{ fontSize: "0.8rem" }}>{isMine ? "You" : msg.senderName}</strong>
                  <span
                    className="badge badge--pending"
                    style={{ fontSize: "0.68rem", minHeight: "18px", padding: "0 6px" }}
                  >
                    {msg.senderRole.toUpperCase()}
                  </span>
                </div>
                {msg.attachmentUrl ? (
                  msg.attachmentType === "image" ? (
                    <Image
                      src={msg.attachmentUrl}
                      alt={msg.attachmentName ?? "Attachment"}
                      width={240}
                      height={180}
                      unoptimized
                      style={{
                        maxWidth: "240px",
                        maxHeight: "180px",
                        width: "auto",
                        height: "auto",
                        borderRadius: "10px",
                        marginBottom: "6px",
                        display: "block",
                      }}
                    />
                  ) : (
                    <a
                      href={msg.attachmentUrl}
                      download={msg.attachmentName ?? "attachment"}
                      className="badge badge--ok"
                      style={{ marginBottom: "6px", display: "inline-block" }}
                    >
                      📎 {msg.attachmentName ?? "Download file"}
                    </a>
                  )
                ) : null}
                <div style={{ whiteSpace: "pre-wrap", fontSize: "0.92rem" }}>{msg.body}</div>
                <div
                  className="muted"
                  style={{ fontSize: "0.7rem", textAlign: "right", marginTop: "4px" }}
                >
                  {new Date(msg.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div
        className="stack"
        style={{
          gap: "6px",
          paddingTop: "10px",
          borderTop: "1px solid var(--border)",
          position: "relative",
        }}
      >
        {pendingAttachment && (
          <div
            className="list-item row"
            style={{
              justifyContent: "space-between",
              alignItems: "center",
              padding: "6px 10px",
            }}
          >
            <span style={{ fontSize: "0.84rem" }}>📎 Ready: {pendingAttachment.name}</span>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setPendingAttachment(null)}
            >
              Remove
            </button>
          </div>
        )}

        {showComposerMenu && (
          <div
            className="card stack"
            style={{
              position: "absolute",
              right: 0,
              bottom: "100%",
              marginBottom: "8px",
              minWidth: "230px",
              zIndex: 40,
              padding: "10px",
              gap: "6px",
            }}
          >
            <label
              className="btn btn--secondary"
              style={{ cursor: "pointer", justifyContent: "flex-start" }}
            >
              📎 Attach Image / File
              <input
                type="file"
                accept="image/*,.pdf,.doc,.docx,.txt"
                style={{ display: "none" }}
                onChange={(e) => void handleAttachFile(e)}
              />
            </label>
          </div>
        )}

        {!canSendMessages ? (
          <div
            className="muted"
            style={{ fontSize: "0.86rem", textAlign: "center", padding: "8px" }}
          >
            {selectedClass.permissions.whoCanSendMessages === "teachers_only"
              ? "Only teachers can send messages in this class."
              : "Only teachers and the Class CR can send messages in this class."}
          </div>
        ) : (
          <form
            className="row"
            style={{ gap: "8px", alignItems: "center" }}
            onSubmit={(e) => void handleSubmit(e)}
          >
            <input
              className="input sc-input"
              style={{ flex: 1 }}
              placeholder={`Message ${selectedClass.name}…`}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
            {canAttachInChat && (
              <button
                type="button"
                aria-label="Class attachment and quick actions"
                title="Attach file or quick action"
                className="btn btn--secondary"
                style={{ padding: "0 12px", minWidth: "42px" }}
                onClick={() => setShowComposerMenu((v) => !v)}
              >
                <svg
                  width={18}
                  height={18}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
              </button>
            )}
            <button
              type="submit"
              className="btn sc-btn-primary"
              disabled={sendingMsg || (!draftText.trim() && !pendingAttachment)}
            >
              {sendingMsg ? "…" : "Send"}
            </button>
          </form>
        )}
      </div>
    </>
  );
}
