"use client";

import Image from "next/image";
import { Paperclip } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { ClassMessageDto, ClassRoomDto } from "@smartcampus/contracts";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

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
        className="stack max-h-[52vh] flex-1 gap-2.5 overflow-y-auto pr-1"
      >
        {loadingMessages ? (
          <p className="muted">Loading class messages…</p>
        ) : messages.length === 0 ? (
          <div className="list-item px-4 py-8 text-center">
            <strong>Welcome to {selectedClass.name}</strong>
            <p className="muted m-0 mt-1.5 text-[0.86rem]">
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
                className={`max-w-[78%] border border-[var(--border)] px-3.5 py-2.5 ${
                  isMine
                    ? "self-end rounded-[14px_14px_4px_14px] bg-sky-500/20"
                    : "self-start rounded-[14px_14px_14px_4px] bg-white/5"
                }`}
              >
                <div className="row mb-1 items-center gap-1.5">
                  <strong className="text-[0.8rem]">{isMine ? "You" : msg.senderName}</strong>
                  <span className="badge badge--pending min-h-[18px] px-1.5 text-[0.68rem]">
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
                      className="mb-1.5 block max-h-[180px] w-auto max-w-[240px] rounded-[10px]"
                    />
                  ) : (
                    <a
                      href={msg.attachmentUrl}
                      download={msg.attachmentName ?? "attachment"}
                      className="badge badge--ok mb-1.5 inline-block"
                    >
                      📎 {msg.attachmentName ?? "Download file"}
                    </a>
                  )
                ) : null}
                <div className="whitespace-pre-wrap text-[0.92rem]">{msg.body}</div>
                <div className="muted mt-1 text-right text-[0.7rem]">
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

      <div className="stack relative gap-1.5 border-t border-[var(--border)] pt-2.5">
        {pendingAttachment && (
          <div className="list-item row items-center justify-between px-2.5 py-1.5">
            <span className="text-[0.84rem]">📎 Ready: {pendingAttachment.name}</span>
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => setPendingAttachment(null)}
            >
              Remove
            </button>
          </div>
        )}

        {!canSendMessages ? (
          <div className="muted p-2 text-center text-[0.86rem]">
            {selectedClass.permissions.whoCanSendMessages === "teachers_only"
              ? "Only teachers can send messages in this class."
              : "Only teachers and the Class CR can send messages in this class."}
          </div>
        ) : (
          <form className="row items-center gap-2" onSubmit={(e) => void handleSubmit(e)}>
            <input
              className="input sc-input flex-1"
              placeholder={`Message ${selectedClass.name}…`}
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
            />
            {canAttachInChat && (
              <Popover open={showComposerMenu} onOpenChange={setShowComposerMenu}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label="Class attachment and quick actions"
                    title="Attach file or quick action"
                    className="btn btn--secondary min-w-[44px] px-3"
                  >
                    <Paperclip className="h-[18px] w-[18px]" aria-hidden="true" />
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="end" className="w-[230px] p-2.5">
                  <label className="btn btn--secondary w-full cursor-pointer justify-start">
                    📎 Attach Image / File
                    <input
                      type="file"
                      accept="image/*,.pdf,.doc,.docx,.txt"
                      className="hidden"
                      onChange={(e) => void handleAttachFile(e)}
                    />
                  </label>
                </PopoverContent>
              </Popover>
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
