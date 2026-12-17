"use client";

import { useRef } from "react";
import type { ClassRoomDto, UserRole } from "@smartcampus/contracts";
import { DEPARTMENTS, SEMESTERS, YEARS } from "../../lib/schedule-storage";

export function ScheduleHeaderControls({
  isTeacher,
  isCr,
  canEdit,
  userRole,
  crClass,
  dept,
  sem,
  year,
  customSemMode,
  customSemInput,
  aiThinkingLabel,
  notice,
  matchError,
  uploadedFileName,
  showScheduleHelp,
  matchedClasses,
  onChangeDept,
  onChangeSem,
  onToggleCustomSemMode,
  onChangeCustomSemInput,
  onChangeYear,
  onUploadFile,
  onAutoArrange,
  onToggleHelp,
}: {
  readonly isTeacher: boolean;
  readonly isCr: boolean;
  readonly canEdit: boolean;
  readonly userRole: UserRole | undefined;
  readonly crClass: ClassRoomDto | null;
  readonly dept: string;
  readonly sem: string;
  readonly year: string;
  readonly customSemMode: boolean;
  readonly customSemInput: string;
  readonly aiThinkingLabel: string | null;
  readonly notice: string | null;
  readonly matchError: string | null;
  readonly uploadedFileName: string | null;
  readonly showScheduleHelp: boolean;
  readonly matchedClasses: readonly string[];
  readonly onChangeDept: (val: string) => void;
  readonly onChangeSem: (val: string) => void;
  readonly onToggleCustomSemMode: (custom: boolean) => void;
  readonly onChangeCustomSemInput: (val: string) => void;
  readonly onChangeYear: (val: string) => void;
  readonly onUploadFile: (file: File | null) => void;
  readonly onAutoArrange: () => void;
  readonly onToggleHelp: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="card stack sc-enter">
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
        }}
      >
        <div>
          <h1 className="card__title" style={{ margin: 0 }}>
            {isTeacher
              ? "My Teaching Schedule (Monday – Saturday)"
              : "Class Schedule (Monday – Saturday)"}
          </h1>
          {!isTeacher && (
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
              {isCr
                ? crClass
                  ? `CR Schedule Editor for ${crClass.name}. Upload a schedule photo or click any slot to edit manually.`
                  : `CR Class Schedule Editor for ${dept} · ${sem} (${year}). Upload a photo or edit slots manually.`
                : userRole === "student"
                  ? `Showing your ${dept} · ${sem} (${year}) class schedule.`
                  : "1-hour periods (Monday – Saturday) with a 15-minute break. Scoped per Department, Semester & Year."}
            </p>
          )}
        </div>
        {!isTeacher && (
          <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
            <select
              className="input sc-input"
              aria-label="Department"
              value={dept}
              onChange={(e) => onChangeDept(e.target.value)}
            >
              {DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              className="input sc-input"
              aria-label="Semester"
              value={customSemMode ? "__custom__" : sem}
              onChange={(e) => {
                if (e.target.value === "__custom__") {
                  onToggleCustomSemMode(true);
                  const num = Math.max(1, Number.parseInt(customSemInput || "13", 10) || 13);
                  onChangeSem(`Sem ${num}`);
                } else {
                  onToggleCustomSemMode(false);
                  onChangeSem(e.target.value);
                }
              }}
            >
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="__custom__">Custom…</option>
            </select>
            {customSemMode && (
              <input
                type="number"
                min={1}
                max={99}
                step={1}
                className="input sc-input"
                aria-label="Custom semester number"
                placeholder="Sem #"
                style={{ width: "92px" }}
                value={customSemInput}
                onChange={(e) => {
                  onChangeCustomSemInput(e.target.value);
                  const num = Number.parseInt(e.target.value, 10);
                  if (Number.isFinite(num) && num >= 1 && num <= 99) {
                    onChangeSem(`Sem ${num}`);
                  }
                }}
              />
            )}
            <select
              className="input sc-input"
              aria-label="Year"
              value={year}
              onChange={(e) => onChangeYear(e.target.value)}
            >
              {YEARS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {aiThinkingLabel && (
        <div
          className="list-item row"
          role="status"
          aria-live="polite"
          style={{
            alignItems: "center",
            gap: "0.65rem",
            borderColor: "rgba(45, 212, 191, 0.45)",
            background: "rgba(20, 184, 166, 0.12)",
          }}
        >
          <span className="sc-btn-spinner" aria-hidden="true" />
          <strong>{aiThinkingLabel}</strong>
        </div>
      )}
      {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
      {matchError && <div className="sc-alert sc-alert--error">{matchError}</div>}

      {canEdit && (
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
            paddingTop: "0.5rem",
            borderTop: "1px solid var(--border)",
          }}
        >
          <div className="row" style={{ alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                e.target.value = "";
                onUploadFile(f);
              }}
            />
            <button
              type="button"
              className="btn btn--secondary"
              disabled={Boolean(aiThinkingLabel)}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload Schedule Photo / File
            </button>
            <span className="muted" style={{ fontSize: "0.82rem" }}>
              {uploadedFileName
                ? `Last uploaded: ${uploadedFileName}`
                : "Upload photo/PDF/CSV or click any slot below to enter manually"}
            </span>
          </div>
          {isTeacher && (
            <div className="row" style={{ alignItems: "center", gap: "0.45rem" }}>
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={Boolean(aiThinkingLabel)}
                onClick={onAutoArrange}
              >
                {aiThinkingLabel ? "AI is thinking…" : "Auto arrange classes"}
              </button>
              <button
                type="button"
                aria-label="Schedule instructions"
                aria-expanded={showScheduleHelp}
                title="How teaching schedule works"
                onClick={onToggleHelp}
                className="btn btn--secondary"
                style={{
                  width: "34px",
                  height: "34px",
                  minHeight: "34px",
                  padding: 0,
                  borderRadius: "999px",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                  fontSize: "0.9rem",
                }}
              >
                ?
              </button>
            </div>
          )}
        </div>
      )}

      {isTeacher && showScheduleHelp && (
        <div
          className="list-item sc-enter"
          role="note"
          style={{
            fontSize: "0.84rem",
            borderColor: "rgba(56, 189, 248, 0.35)",
            background: "rgba(56, 189, 248, 0.08)",
          }}
        >
          Your combined teaching schedule across all your classes (Class on top, Subject below). Add
          periods manually or upload a file, then press Auto arrange classes to compare and sync
          with the backend.
        </div>
      )}

      {isTeacher && matchedClasses.length > 0 && (
        <div className="row" style={{ alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
          <span className="muted" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
            Arranged Classes:
          </span>
          {matchedClasses.map((cls) => (
            <span key={cls} className="badge badge--ok">
              {cls}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
