"use client";

import { useEffect, useRef, useState } from "react";
import type { ClassQrPayload } from "@smartcampus/contracts";
import { fetchClassQr } from "../../lib/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

function isSafeQrImageSrc(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const val = raw.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val)) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function ClassInviteQrModal({
  classId,
  className,
  onClose,
}: {
  readonly classId: string;
  readonly className: string;
  readonly onClose: () => void;
}) {
  const [qrData, setQrData] = useState<ClassQrPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showStudentQr, setShowStudentQr] = useState(true);
  const [showTeacherQr, setShowTeacherQr] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let active = true;
    void fetchClassQr(classId).then((res) => {
      if (!active) return;
      if (res.ok) setQrData(res.data);
      else setError(res.error.message);
      setLoading(false);
    });
    return () => {
      active = false;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [classId]);

  function copyLink(path: string, label: string) {
    const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    void navigator.clipboard?.writeText(full).catch(() => undefined);
    setCopiedMsg(`${label} link copied!`);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedMsg(null);
    }, 2200);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-[560px] max-h-[90vh]">
        <div className="row items-center justify-between">
          <div>
            <DialogTitle className="card__title m-0">Invite Links &amp; QR Codes</DialogTitle>
            <DialogDescription className="muted m-0 mt-0.5 text-[0.84rem]">
              {className}
            </DialogDescription>
          </div>
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {copiedMsg ? <div className="sc-alert sc-alert--success">{copiedMsg}</div> : null}
        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}

        {loading ? (
          <p className="muted">Generating invite QR codes…</p>
        ) : qrData ? (
          <div className="stack gap-3.5">
            <div className="list-item stack gap-2">
              <div className="row items-center justify-between">
                <strong>Student Invite</strong>
                <code className="font-bold">{qrData.studentInviteCode}</code>
              </div>
              <div className="row flex-wrap gap-2">
                <button
                  type="button"
                  className="btn sc-btn-primary whitespace-nowrap leading-tight"
                  onClick={() => copyLink(qrData.studentInvitePath, "Student Invite")}
                >
                  Copy Student Link
                </button>
                <button
                  type="button"
                  className="btn btn--secondary whitespace-nowrap leading-tight"
                  onClick={() => setShowStudentQr((v) => !v)}
                >
                  {showStudentQr ? "Hide QR Code" : "Show QR Code"}
                </button>
              </div>
              {showStudentQr && isSafeQrImageSrc(qrData.studentQrDataUrl) && (
                <div className="pt-1.5 text-center">
                  <img
                    src={qrData.studentQrDataUrl}
                    alt="Student invite QR code"
                    width={210}
                    height={210}
                    className="mx-auto rounded-xl border border-[var(--border)] bg-white p-2"
                  />
                </div>
              )}
            </div>

            {qrData.teacherInviteCode && qrData.teacherInvitePath && qrData.teacherQrDataUrl ? (
              <div className="list-item stack gap-2">
                <div className="row items-center justify-between">
                  <strong>Teacher Invite (Co-Teacher)</strong>
                  <code className="font-bold">{qrData.teacherInviteCode}</code>
                </div>
                <p className="muted m-0 text-[0.8rem]">
                  Share ONLY with fellow faculty so they can co-teach this class.
                </p>
                <div className="row flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn sc-btn-primary whitespace-nowrap leading-tight"
                    onClick={() => copyLink(qrData.teacherInvitePath!, "Teacher Invite")}
                  >
                    Copy Teacher Link
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary whitespace-nowrap leading-tight"
                    onClick={() => setShowTeacherQr((v) => !v)}
                  >
                    {showTeacherQr ? "Hide QR Code" : "Show QR Code"}
                  </button>
                </div>
                {showTeacherQr && isSafeQrImageSrc(qrData.teacherQrDataUrl) && (
                  <div className="pt-1.5 text-center">
                    <img
                      src={qrData.teacherQrDataUrl}
                      alt="Teacher invite QR code"
                      width={210}
                      height={210}
                      className="mx-auto rounded-xl border border-[var(--border)] bg-white p-2"
                    />
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
