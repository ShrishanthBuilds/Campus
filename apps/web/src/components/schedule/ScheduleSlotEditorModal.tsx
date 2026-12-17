"use client";

import type { FormEvent } from "react";
import type { ClassRoomDto } from "@smartcampus/contracts";

export function ScheduleSlotEditorModal({
  editingKey,
  isTeacher,
  crClass,
  dept,
  sem,
  hasExistingCell,
  editSubject,
  editTeacher,
  editRoom,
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
  readonly editSubject: string;
  readonly editTeacher: string;
  readonly editRoom: string;
  readonly onChangeSubject: (val: string) => void;
  readonly onChangeTeacher: (val: string) => void;
  readonly onChangeRoom: (val: string) => void;
  readonly onSave: (e: FormEvent) => void;
  readonly onRemove: () => void;
  readonly onCancel: () => void;
}) {
  return (
    <section className="card stack sc-enter">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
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
          {isTeacher ? (
            <>
              <input
                type="text"
                className="input sc-input"
                placeholder="Class & Semester (e.g. AIML · Sem 3 (2026))"
                value={editTeacher}
                onChange={(e) => onChangeTeacher(e.target.value)}
                required
              />
              <input
                type="text"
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
                className="input sc-input"
                placeholder="Subject name & code (e.g. Machine Learning AI301)"
                value={editSubject}
                onChange={(e) => onChangeSubject(e.target.value)}
                required
              />
              <input
                type="text"
                className="input sc-input"
                placeholder="Teacher name"
                value={editTeacher}
                onChange={(e) => onChangeTeacher(e.target.value)}
              />
            </>
          )}
        </div>
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
        >
          <input
            type="text"
            className="input sc-input"
            style={{ maxWidth: "240px" }}
            placeholder="Room / Lab (optional)"
            value={editRoom}
            onChange={(e) => onChangeRoom(e.target.value)}
          />
          <div className="row" style={{ gap: "0.5rem" }}>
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
  );
}
