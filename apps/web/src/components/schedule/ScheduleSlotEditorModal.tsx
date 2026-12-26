"use client";

import { useEffect, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { ClassRoomDto } from "@smartcampus/contracts";
import { parseSlotRangeMinutes, SCHEDULE_DAYS } from "../../lib/schedule-grid";

function minsToInputTime(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

export function ScheduleSlotEditorModal({
  editingKey,
  isTeacher,
  crClass,
  dept,
  sem,
  hasExistingCell,
  editDay,
  editTimeSlot,
  editSubject,
  editTeacher,
  editRoom,
  onChangeDay,
  onChangeTimeSlot,
  onChangeSubject,
  onChangeTeacher,
  onChangeRoom,
  onSave,
  onRemove,
  onCancel,
}: {
  readonly editingKey: string;
  readonly isTeacher: boolean;
  readonly crClass: ClassRoomDto | null;
  readonly dept: string;
  readonly sem: string;
  readonly hasExistingCell: boolean;
  readonly editDay: string;
  readonly editTimeSlot: string;
  readonly editSubject: string;
  readonly editTeacher: string;
  readonly editRoom: string;
  readonly onChangeDay: (val: string) => void;
  readonly onChangeTimeSlot: (val: string) => void;
  readonly onChangeSubject: (val: string) => void;
  readonly onChangeTeacher: (val: string) => void;
  readonly onChangeRoom: (val: string) => void;
  readonly onSave: (e: FormEvent) => void;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}) {
  const range = parseSlotRangeMinutes(editTimeSlot);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isTeacher ? "Edit Teaching Slot" : "Edit Class Slot"}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 8, 22, 0.72)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 10000,
        padding: "16px",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <section
        className="card stack sc-enter"
        style={{ width: "100%", maxWidth: "700px", maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="row items-center justify-between">
          <strong>
            {isTeacher ? "Edit Teaching Slot" : `Edit ${crClass?.name ?? `${dept} (${sem})`}`} ·{" "}
            {editingKey.replace("|", " · ")}
          </strong>
          <button type="button" className="btn btn--secondary" onClick={onCancel}>
            Cancel
          </button>
        </div>
        <form className="stack" onSubmit={onSave}>
          <div className="grid-2">
            <label className="sc-field">
              <span className="sc-field__label">Day</span>
              <select
                className="select sc-input"
                value={editDay}
                onChange={(e) => onChangeDay(e.target.value)}
              >
                {SCHEDULE_DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Time Slot</span>
              <div className="row" style={{ gap: "6px", flexWrap: "nowrap" }}>
                <input
                  type="time"
                  aria-label="Period start time"
                  className="input sc-input"
                  style={{ minWidth: 0, flex: 1 }}
                  value={range ? minsToInputTime(range[0]) : "09:00"}
                  onChange={(e) => {
                    const endStr = range ? minsToInputTime(range[1]) : "10:00";
                    onChangeTimeSlot(`${e.target.value}-${endStr}`);
                  }}
                />
                <input
                  type="time"
                  aria-label="Period end time"
                  className="input sc-input"
                  style={{ minWidth: 0, flex: 1 }}
                  value={range ? minsToInputTime(range[1]) : "10:00"}
                  onChange={(e) => {
                    const startStr = range ? minsToInputTime(range[0]) : "09:00";
                    onChangeTimeSlot(`${startStr}-${e.target.value}`);
                  }}
                />
                <input
                  type="text"
                  aria-label="Time slot range"
                  className="input sc-input"
                  style={{ minWidth: 0, flex: 1.15 }}
                  placeholder="09:00-10:00"
                  value={editTimeSlot}
                  onChange={(e) => onChangeTimeSlot(e.target.value)}
                  required
                />
              </div>
            </label>
            {isTeacher ? (
              <>
                <input
                  type="text"
                  aria-label="Class and semester"
                  className="input sc-input"
                  placeholder="Class & Sem (e.g. AIML · Sem 3)"
                  value={editTeacher}
                  onChange={(e) => onChangeTeacher(e.target.value)}
                  required
                />
                <input
                  type="text"
                  aria-label="Subject name and code"
                  className="input sc-input"
                  placeholder="Subject name & code (e.g. Machine Learning AI301)"
                  value={editSubject}
                  onChange={(e) => onChangeSubject(e.target.value)}
                  required
                />
              </>
            ) : (
              <>
                <input
                  type="text"
                  aria-label="Subject name and code"
                  className="input sc-input"
                  placeholder="Subject name & code (e.g. Machine Learning AI301)"
                  value={editSubject}
                  onChange={(e) => onChangeSubject(e.target.value)}
                  required
                />
                <input
                  type="text"
                  aria-label="Teacher name"
                  className="input sc-input"
                  placeholder="Teacher name"
                  value={editTeacher}
                  onChange={(e) => onChangeTeacher(e.target.value)}
                />
              </>
            )}
          </div>
          <div className="row flex-wrap items-center justify-between">
            <input
              type="text"
              aria-label="Room or lab"
              className="input sc-input max-w-[240px]"
              placeholder="Room / Lab (optional)"
              value={editRoom}
              onChange={(e) => onChangeRoom(e.target.value)}
            />
            <div className="row gap-2">
              {hasExistingCell && (
                <button type="button" className="btn btn--secondary" onClick={onRemove}>
                  Remove Class
                </button>
              )}
              <button type="submit" className="btn sc-btn-primary">
                Save Class
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalNode, document.body) : modalNode;
}
