"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { ClassQrPayload } from "@smartcampus/contracts";
import { fetchClassQr } from "../../lib/api";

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
    };
  }, [classId]);

  function copyLink(path: string, label: string) {
    const full = typeof window !== "undefined" ? `${window.location.origin}${path}` : path;
    void navigator.clipboard?.writeText(full);
    setCopiedMsg(`${label} link copied!`);
    window.setTimeout(() => setCopiedMsg(null), 2200);
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Class Invites and QR Codes"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 8, 22, 0.84)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 10000,
      }}
    >
      <div
        className="card stack sc-enter"
        style={{ width: "min(560px, 100%)", maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 className="card__title" style={{ margin: 0 }}>
              Invite Links &amp; QR Codes
            </h2>
            <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.84rem" }}>
              {className}
            </p>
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
          <div className="stack" style={{ gap: "14px" }}>
            <div className="list-item stack" style={{ gap: "8px" }}>
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <strong>Student Invite</strong>
                <code style={{ fontWeight: 700 }}>{qrData.studentInviteCode}</code>
              </div>
              <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn sc-btn-primary"
                  style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
                  onClick={() => copyLink(qrData.studentInvitePath, "Student Invite")}
                >
                  Copy Student Link
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
                  onClick={() => setShowStudentQr((v) => !v)}
                >
                  {showStudentQr ? "Hide QR Code" : "Show QR Code"}
                </button>
              </div>
              {showStudentQr && (
                <div style={{ textAlign: "center", paddingTop: "6px" }}>
                  <img
                    src={qrData.studentQrDataUrl}
                    alt="Student invite QR code"
                    width={210}
                    height={210}
                    style={{
                      borderRadius: "12px",
                      background: "#ffffff",
                      padding: "8px",
                      border: "1px solid var(--border)",
                    }}
                  />
                </div>
              )}
            </div>

            {qrData.teacherInviteCode && qrData.teacherInvitePath && qrData.teacherQrDataUrl ? (
              <div className="list-item stack" style={{ gap: "8px" }}>
                <div
                  className="row"
                  style={{ justifyContent: "space-between", alignItems: "center" }}
                >
                  <strong>Teacher Invite (Co-Teacher)</strong>
                  <code style={{ fontWeight: 700 }}>{qrData.teacherInviteCode}</code>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
                  Share ONLY with fellow faculty so they can co-teach this class.
                </p>
                <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn sc-btn-primary"
                    style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
                    onClick={() => copyLink(qrData.teacherInvitePath!, "Teacher Invite")}
                  >
                    Copy Teacher Link
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
                    onClick={() => setShowTeacherQr((v) => !v)}
                  >
                    {showTeacherQr ? "Hide QR Code" : "Show QR Code"}
                  </button>
                </div>
                {showTeacherQr && (
                  <div style={{ textAlign: "center", paddingTop: "6px" }}>
                    <img
                      src={qrData.teacherQrDataUrl}
                      alt="Teacher invite QR code"
                      width={210}
                      height={210}
                      style={{
                        borderRadius: "12px",
                        background: "#ffffff",
                        padding: "8px",
                        border: "1px solid var(--border)",
                      }}
                    />
                  </div>
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
