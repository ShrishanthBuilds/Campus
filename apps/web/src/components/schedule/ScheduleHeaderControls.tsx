"use client";

import { HelpCircle, SlidersHorizontal, Sparkles, Upload } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { UserRole } from "@smartcampus/contracts";

export function ScheduleHeaderControls({
  isTeacher,
  canEdit,
  userRole,
  aiThinkingLabel,
  notice,
  matchError,
  uploadedFileName,
  showScheduleHelp,
  matchedClasses,
  onUploadFile,
  onAutoArrange,
  onToggleHelp,
}: {
  readonly isTeacher: boolean;
  readonly canEdit: boolean;
  readonly userRole: UserRole | undefined;
  readonly aiThinkingLabel: string | null;
  readonly notice: string | null;
  readonly matchError: string | null;
  readonly uploadedFileName: string | null;
  readonly showScheduleHelp: boolean;
  readonly matchedClasses: readonly string[];
  readonly onUploadFile: (file: File | null) => void;
  readonly onAutoArrange: () => void;
  readonly onToggleHelp: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <section className="card stack sc-enter">
      <div className="row flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="card__title m-0">{isTeacher ? "My Teaching Schedule" : "My Schedule"}</h1>
          <p className="muted m-0 mt-0.5 text-[0.86rem] leading-relaxed">
            {isTeacher
              ? "Your teaching week, calmly organized across all your classes."
              : "Your week, calmly organized from all your joined classes."}
          </p>
        </div>
      </div>

      {aiThinkingLabel && (
        <div
          className="list-item row sc-enter items-center gap-2.5 border-emerald-500/40 bg-emerald-500/10"
          role="status"
          aria-live="polite"
        >
          <span className="sc-btn-spinner shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <strong className="block text-[0.88rem]">{aiThinkingLabel}</strong>
            <span className="muted text-[0.78rem]">
              Taking a moment so nothing overlaps — your current schedule stays safe.
            </span>
          </div>
        </div>
      )}
      {notice && (
        <div className="sc-alert sc-alert--success" role="status">
          {notice}
        </div>
      )}
      {matchError && (
        <div className="sc-alert sc-alert--error" role="alert">
          {matchError}
        </div>
      )}

      {(canEdit || userRole === "student") && (
        <div className="row flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
          {canEdit ? (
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
                className="btn btn--secondary inline-flex min-h-10 items-center justify-center gap-1.5"
                disabled={Boolean(aiThinkingLabel)}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Upload Schedule</span>
              </button>
              <span className="muted text-[0.82rem]">
                {uploadedFileName
                  ? `Uploaded: ${uploadedFileName}`
                  : "Upload a file or click any cell below"}
              </span>
            </div>
          ) : (
            <span className="muted text-[0.82rem]">
              Compare your joined classes, pick lab batches, and spot clashes easily.
            </span>
          )}
          {(isTeacher || userRole === "student" || userRole === "cr") && (
            <div className="row flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn sc-btn-primary inline-flex min-h-10 items-center justify-center gap-1.5"
                disabled={Boolean(aiThinkingLabel)}
                onClick={onAutoArrange}
              >
                <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{aiThinkingLabel ? "Analyzing & sorting…" : "Auto Arrange"}</span>
              </button>
              <Link
                href="/profile#teaching"
                className="btn btn--secondary inline-flex min-h-10 items-center justify-center gap-1.5"
              >
                <SlidersHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Customize</span>
              </Link>
              <button
                type="button"
                aria-label="Schedule help"
                aria-expanded={showScheduleHelp}
                title="How auto arrange works"
                onClick={onToggleHelp}
                className="btn btn--secondary inline-flex h-10 min-h-10 w-10 items-center justify-center rounded-full p-0"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      )}

      {showScheduleHelp && (
        <div
          className="list-item sc-enter border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[0.85rem] leading-relaxed"
          role="note"
        >
          {isTeacher
            ? "Double-click any timing cell to edit timings directly. Use Customize to pick the subjects and classes you teach, then press Auto Arrange to build your weekly schedule."
            : "Press Auto Arrange to combine your joined class schedules, filter your lab batch (e.g. B1/B2), detect conflicts, and optionally weave smart study blocks from upcoming deadlines. Use Customize to adjust your batch and study settings."}
        </div>
      )}

      {matchedClasses.length > 0 && (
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
