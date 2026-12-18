"use client";

import Link from "next/link";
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
      <div className="row flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="card__title m-0">
            {isTeacher
              ? "My Teaching Schedule (Monday – Saturday)"
              : "Class Schedule (Monday – Saturday)"}
          </h1>
          {!isTeacher && (
            <p className="muted m-0 mt-0.5 text-[0.86rem]">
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
          <div className="row flex-wrap gap-2">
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
                className="input sc-input w-[92px]"
                aria-label="Custom semester number"
                placeholder="Sem #"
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
          className="list-item row items-center gap-2.5 border-teal-400/45 bg-teal-500/10"
          role="status"
          aria-live="polite"
        >
          <span className="sc-btn-spinner" aria-hidden="true" />
          <strong>{aiThinkingLabel}</strong>
        </div>
      )}
      {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
      {matchError && <div className="sc-alert sc-alert--error">{matchError}</div>}

      {canEdit && (
        <div className="row flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-2">
          <div className="row flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
              className="hidden"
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
              Upload Schedule
            </button>
            <span className="muted text-[0.82rem]">
              {uploadedFileName
                ? `Uploaded: ${uploadedFileName}`
                : "Upload file or click any cell below"}
            </span>
          </div>
          {isTeacher && (
            <div className="row flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={Boolean(aiThinkingLabel)}
                onClick={onAutoArrange}
              >
                {aiThinkingLabel ? "AI is thinking…" : "Auto Arrange"}
              </button>
              <Link href="/profile#teaching" className="btn btn--secondary">
                Customize
              </Link>
              <button
                type="button"
                aria-label="Schedule help"
                aria-expanded={showScheduleHelp}
                title="How teaching schedule works"
                onClick={onToggleHelp}
                className="btn btn--secondary inline-flex h-[34px] min-h-[34px] w-[34px] items-center justify-center rounded-full p-0 text-[0.9rem] font-bold"
              >
                ?
              </button>
            </div>
          )}
        </div>
      )}

      {isTeacher && showScheduleHelp && (
        <div
          className="list-item sc-enter border-sky-400/35 bg-sky-400/10 text-[0.84rem]"
          role="note"
        >
          Double-click any timing cell to edit timings directly. Use Customize to pick the subjects
          and classes you teach, then press Auto Arrange to build your weekly schedule.
        </div>
      )}

      {isTeacher && matchedClasses.length > 0 && (
        <div className="row flex-wrap items-center gap-2">
          <span className="muted text-[0.82rem] font-semibold">Arranged Classes:</span>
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
