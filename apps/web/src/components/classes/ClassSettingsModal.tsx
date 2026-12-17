"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AcademicCatalogPayload,
  ClassJoinLogDto,
  ClassRoomDto,
  WhoCanEditInfo,
  WhoCanPostResources,
  WhoCanSendMessages,
} from "@smartcampus/contracts";
import {
  assignClassCr,
  deleteClassRoom,
  fetchClassJoinLogs,
  removeClassMember,
  updateClassRoom,
} from "../../lib/api";
import { resizeLogoToDataUrl } from "./ClassCreateModal";

export function ClassSettingsModal({
  cls,
  catalog,
  onClose,
  onUpdated,
  onDeleted,
}: {
  readonly cls: ClassRoomDto;
  readonly catalog?: AcademicCatalogPayload | null;
  readonly onClose: () => void;
  readonly onUpdated: () => Promise<void>;
  readonly onDeleted: () => Promise<void>;
}) {
  const canEditInfo =
    cls.isTeacherInClass ||
    (cls.isCrInClass &&
      (cls.permissions.whoCanEditInfo === "teachers_cr" ||
        cls.permissions.whoCanEditInfo === "everyone")) ||
    ((cls.myMembershipStatus === "active" || cls.myMembershipStatus === "approved") &&
      cls.permissions.whoCanEditInfo === "everyone");
  const isTeacher = cls.isTeacherInClass;

  const [name, setName] = useState(cls.name);
  const [description, setDescription] = useState(cls.description ?? "");
  const [logoUrl, setLogoUrl] = useState(cls.logoUrl ?? "");
  const [branchId, setBranchId] = useState(cls.branchId ?? "");
  const initialSemMatch = /\d+/.exec(cls.semesterLabel ?? "");
  const [semesterNumber, setSemesterNumber] = useState(initialSemMatch ? initialSemMatch[0] : "");
  const [whoCanSendMessages, setWhoCanSendMessages] = useState<WhoCanSendMessages>(
    cls.permissions.whoCanSendMessages,
  );
  const [whoCanEditInfo, setWhoCanEditInfo] = useState<WhoCanEditInfo>(
    cls.permissions.whoCanEditInfo,
  );
  const [whoCanPostResources, setWhoCanPostResources] = useState<WhoCanPostResources>(
    cls.permissions.whoCanPostResources,
  );
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<{ id: string; name: string } | null>(null);
  const [confirmDeleteClass, setConfirmDeleteClass] = useState(false);
  const [joinLogs, setJoinLogs] = useState<ClassJoinLogDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isTeacher) return;
    void fetchClassJoinLogs(cls.id).then((res) => {
      if (res.ok) setJoinLogs(res.data.joinLogs);
    });
  }, [cls.id, isTeacher]);

  async function handleLogoChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      setLogoUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process image.");
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const parsedSemNum = semesterNumber.trim() ? Number.parseInt(semesterNumber.trim(), 10) : null;
    const res = await updateClassRoom(cls.id, {
      name: name.trim(),
      description: description.trim() || null,
      logoUrl: logoUrl.trim() || null,
      ...(isTeacher
        ? {
            branchId: branchId || null,
            ...(parsedSemNum &&
            Number.isFinite(parsedSemNum) &&
            parsedSemNum >= 1 &&
            parsedSemNum <= 99
              ? { semesterNumber: parsedSemNum }
              : {}),
            whoCanSendMessages,
            whoCanEditInfo,
            whoCanPostResources,
          }
        : {}),
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice("Class details updated.");
    await onUpdated();
  }

  async function handleAppointCr(studentId: string | null) {
    setError(null);
    setNotice(null);
    setBusyId(studentId ?? "remove-cr");
    const res = await assignClassCr(cls.id, studentId);
    setBusyId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(studentId ? "Student appointed as Class CR!" : "CR role removed.");
    await onUpdated();
  }

  async function handleConfirmRemoveMember() {
    if (!confirmRemove) return;
    setError(null);
    setBusyId(confirmRemove.id);
    const res = await removeClassMember(cls.id, confirmRemove.id);
    setBusyId(null);
    setConfirmRemove(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(`${confirmRemove.name} was removed from this class (account remains active).`);
    await onUpdated();
  }

  async function handleDeleteClass() {
    setError(null);
    setSaving(true);
    const res = await deleteClassRoom(cls.id);
    setSaving(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await onDeleted();
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Class Settings and Members"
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
        style={{ width: "min(680px, 100%)", maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 className="card__title" style={{ margin: 0 }}>
            Class Info, Permissions &amp; Members
          </h2>
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
        {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}

        {canEditInfo && (
          <form className="stack" onSubmit={(e) => void handleSaveSettings(e)}>
            <div className="row" style={{ gap: "12px", alignItems: "center" }}>
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt={name}
                  width={56}
                  height={56}
                  style={{
                    borderRadius: "14px",
                    objectFit: "cover",
                    border: "1px solid var(--border)",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: "14px",
                    background: "linear-gradient(135deg, #0ea5e9, #6366f1)",
                    color: "#fff",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: "1.1rem",
                  }}
                >
                  {name.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="row" style={{ gap: "8px" }}>
                <label className="btn btn--secondary" style={{ cursor: "pointer" }}>
                  Change Logo
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(e) => void handleLogoChange(e)}
                  />
                </label>
                {logoUrl ? (
                  <button type="button" className="btn btn--ghost" onClick={() => setLogoUrl("")}>
                    Remove Logo
                  </button>
                ) : null}
              </div>
            </div>

            <label className="sc-field">
              <span className="sc-field__label">Class Name</span>
              <input
                className="input sc-input"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            <label className="sc-field">
              <span className="sc-field__label">Class Description</span>
              <textarea
                className="input sc-input"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>

            {isTeacher && (
              <div className="grid-2">
                {catalog && catalog.branches.length > 0 && (
                  <label className="sc-field">
                    <span className="sc-field__label">Department / Branch</span>
                    <select
                      className="select sc-input"
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                    >
                      <option value="">Unspecified</option>
                      {catalog.branches
                        .filter((b) => b.collegeId === cls.collegeId)
                        .map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
                <label className="sc-field">
                  <span className="sc-field__label">Semester Number (1–99)</span>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    className="input sc-input"
                    placeholder="e.g. 3"
                    value={semesterNumber}
                    onChange={(e) => setSemesterNumber(e.target.value)}
                  />
                </label>
              </div>
            )}

            {isTeacher && (
              <div className="list-item stack" style={{ gap: "8px" }}>
                <strong>Group Permissions</strong>
                <div className="grid-2">
                  <label className="sc-field">
                    <span className="sc-field__label">Who can send messages</span>
                    <select
                      className="select sc-input"
                      value={whoCanSendMessages}
                      onChange={(e) => setWhoCanSendMessages(e.target.value as WhoCanSendMessages)}
                    >
                      <option value="everyone">Everyone</option>
                      <option value="teachers_cr">Teachers &amp; CR only</option>
                      <option value="teachers_only">Teachers only</option>
                    </select>
                  </label>
                  <label className="sc-field">
                    <span className="sc-field__label">Who can edit class info</span>
                    <select
                      className="select sc-input"
                      value={whoCanEditInfo}
                      onChange={(e) => setWhoCanEditInfo(e.target.value as WhoCanEditInfo)}
                    >
                      <option value="teachers_only">Teachers only</option>
                      <option value="teachers_cr">Teachers &amp; CR</option>
                      <option value="everyone">Teachers, CR &amp; Students (+ student)</option>
                    </select>
                  </label>
                </div>
                <label className="sc-field">
                  <span className="sc-field__label">Who can post attachments</span>
                  <select
                    className="select sc-input"
                    value={whoCanPostResources}
                    onChange={(e) => setWhoCanPostResources(e.target.value as WhoCanPostResources)}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="teachers_cr">Teachers &amp; CR only</option>
                    <option value="teachers_only">Teachers only</option>
                  </select>
                </label>
              </div>
            )}

            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              {isTeacher ? (
                <button
                  type="button"
                  className="btn btn--danger"
                  disabled={saving}
                  onClick={() => setConfirmDeleteClass(true)}
                >
                  Delete Class
                </button>
              ) : (
                <span />
              )}
              <button type="submit" className="btn sc-btn-primary" disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </form>
        )}

        {confirmDeleteClass && (
          <div className="list-item stack" style={{ borderColor: "rgba(239,68,68,0.5)" }}>
            <strong>Delete &ldquo;{cls.name}&rdquo; permanently?</strong>
            <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
              This deletes the class group, invite codes, chat messages, and memberships.
            </p>
            <div className="row" style={{ gap: "8px", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={saving}
                onClick={() => setConfirmDeleteClass(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                disabled={saving}
                onClick={() => void handleDeleteClass()}
              >
                {saving ? "Deleting…" : "Confirm Delete"}
              </button>
            </div>
          </div>
        )}

        <div className="stack" style={{ gap: "8px" }}>
          <strong>Teachers ({cls.teachers.length})</strong>
          {cls.teachers.map((t) => (
            <div
              key={t.id}
              className="list-item row"
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <div>
                <strong>{t.displayName}</strong>
                <div className="muted" style={{ fontSize: "0.78rem" }}>
                  {t.email}
                </div>
              </div>
              <span className="badge badge--ok">{t.isOwner ? "Creator" : "Co-Teacher"}</span>
            </div>
          ))}
        </div>

        {isTeacher && (
          <div className="stack" style={{ gap: "8px" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <strong>Students in Class ({cls.classMembers.length})</strong>
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                Only a teacher can appoint an enrolled student as CR
              </span>
            </div>
            {cls.classMembers.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No students have joined yet. Share the Student Invite Link or QR code!
              </p>
            ) : (
              cls.classMembers.map((m) => (
                <div
                  key={m.id}
                  className="list-item row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <div>
                    <strong>{m.name}</strong>{" "}
                    {m.isCr ? <span className="badge badge--ok">CR</span> : null}
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      {m.email}
                    </div>
                  </div>
                  <div className="row" style={{ gap: "6px" }}>
                    {m.isCr ? (
                      <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={busyId !== null}
                        onClick={() => void handleAppointCr(null)}
                      >
                        Remove CR
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn sc-btn-primary"
                        disabled={busyId !== null}
                        onClick={() => void handleAppointCr(m.id)}
                      >
                        Appoint CR
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--danger"
                      disabled={busyId !== null}
                      onClick={() => setConfirmRemove({ id: m.id, name: m.name })}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {isTeacher && joinLogs.length > 0 && (
          <div className="stack" style={{ gap: "6px" }}>
            <strong>Recent Join Logs</strong>
            {joinLogs.slice(0, 15).map((log) => (
              <div key={log.id} className="list-item" style={{ fontSize: "0.84rem" }}>
                <div>{log.summary}</div>
                <div className="muted" style={{ fontSize: "0.74rem" }}>
                  {new Date(log.joinedAt).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}

        {confirmRemove && (
          <div className="list-item stack" style={{ borderColor: "rgba(239,68,68,0.45)" }}>
            <strong>Remove {confirmRemove.name} from this class?</strong>
            <p className="muted" style={{ margin: 0, fontSize: "0.82rem" }}>
              Only their membership in &ldquo;{cls.name}&rdquo; will be removed. Their user account
              stays active.
            </p>
            <div className="row" style={{ gap: "8px", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setConfirmRemove(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => void handleConfirmRemoveMember()}
              >
                Confirm Remove
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
