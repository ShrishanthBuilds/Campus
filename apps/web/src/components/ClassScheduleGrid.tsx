"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import type { ClassRoomDto } from "@smartcampus/contracts";
import type { ProgressStageEvent } from "../lib/api/client";
import {
  buildPeriodRowsForEntries,
  getSubjectTint,
  normalizeScheduleDay,
  normalizeScheduleTimeSlot,
  SCHEDULE_DAYS,
} from "../lib/schedule-grid";

export interface ClassScheduleEntryPayload {
  readonly day: string;
  readonly timeSlot: string;
  readonly subject: string;
  readonly room?: string | null;
  readonly teacherName?: string | null;
}

interface IndexedEntry {
  readonly index: number;
  readonly entry: ClassRoomDto["timetableEntries"][number];
}

export function ClassScheduleGrid({
  classNameTitle,
  entries,
  canModify,
  uploading,
  uploadStage,
  saving,
  onUploadFile,
  onSaveEntries,
}: {
  readonly classNameTitle: string;
  readonly entries: ClassRoomDto["timetableEntries"];
  readonly canModify: boolean;
  readonly uploading: boolean;
  readonly uploadStage?: ProgressStageEvent | null;
  readonly saving: boolean;
  readonly onUploadFile: (e: ChangeEvent<HTMLInputElement>) => void;
  readonly onSaveEntries: (
    nextEntries: ClassScheduleEntryPayload[],
    noticeMessage: string,
  ) => Promise<boolean>;
}) {
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [slotDay, setSlotDay] = useState<string>("Monday");
  const [slotTime, setSlotTime] = useState<string>("09:00-10:00");
  const [slotSubject, setSlotSubject] = useState<string>("");
  const [slotTeacher, setSlotTeacher] = useState<string>("");
  const [slotRoom, setSlotRoom] = useState<string>("");

  const periodRows = buildPeriodRowsForEntries(entries);
  const indexedByCell = new Map<string, IndexedEntry>();
  entries.forEach((entry, index) => {
    const key = `${normalizeScheduleDay(entry.day)}|${normalizeScheduleTimeSlot(entry.timeSlot)}`;
    if (!indexedByCell.has(key)) {
      indexedByCell.set(key, { index, entry });
    }
  });

  function openNewCell(day: string, timeSlot: string) {
    if (!canModify) return;
    setEditingIndex(null);
    setSlotDay(day);
    setSlotTime(timeSlot);
    setSlotSubject("");
    setSlotTeacher("");
    setSlotRoom("");
    setEditorOpen(true);
  }

  function openEditCell(target: IndexedEntry) {
    if (!canModify) return;
    setEditingIndex(target.index);
    setSlotDay(normalizeScheduleDay(target.entry.day));
    setSlotTime(normalizeScheduleTimeSlot(target.entry.timeSlot));
    setSlotSubject(target.entry.subject);
    setSlotTeacher(target.entry.teacherName ?? "");
    setSlotRoom(target.entry.room ?? "");
    setEditorOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!slotSubject.trim()) return;
    const updated: ClassScheduleEntryPayload = {
      day: normalizeScheduleDay(slotDay),
      timeSlot: normalizeScheduleTimeSlot(slotTime) || "09:00-10:00",
      subject: slotSubject.trim(),
      room: slotRoom.trim() || null,
      teacherName: slotTeacher.trim() || null,
    };

    const base = entries.map((item) => ({
      day: item.day,
      timeSlot: item.timeSlot,
      subject: item.subject,
      room: item.room ?? null,
      teacherName: item.teacherName ?? null,
    }));

    let nextEntries: ClassScheduleEntryPayload[];
    if (editingIndex !== null && base[editingIndex]) {
      nextEntries = base.map((item, idx) => (idx === editingIndex ? updated : item));
    } else {
      const existingAtTarget = base.findIndex(
        (item) =>
          normalizeScheduleDay(item.day) === updated.day &&
          normalizeScheduleTimeSlot(item.timeSlot) === updated.timeSlot,
      );
      if (existingAtTarget >= 0) {
        nextEntries = base.map((item, idx) => (idx === existingAtTarget ? updated : item));
      } else {
        nextEntries = [...base, updated];
      }
    }

    const ok = await onSaveEntries(nextEntries, `Updated schedule for ${classNameTitle}.`);
    if (ok) {
      setEditorOpen(false);
      setEditingIndex(null);
      setSlotSubject("");
      setSlotTeacher("");
      setSlotRoom("");
    }
  }

  async function handleRemove() {
    if (editingIndex === null) return;
    const nextEntries = entries
      .filter((_, idx) => idx !== editingIndex)
      .map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        subject: item.subject,
        room: item.room ?? null,
        teacherName: item.teacherName ?? null,
      }));
    const ok = await onSaveEntries(nextEntries, `Removed schedule slot from ${classNameTitle}.`);
    if (ok) {
      setEditorOpen(false);
      setEditingIndex(null);
    }
  }

  return (
    <div className="stack">
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div>
          <h2 className="card__title" style={{ margin: 0 }}>
            Class Schedule (Monday – Saturday)
          </h2>
          <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
            {canModify
              ? "Click any cell below to add, edit, or remove periods, or upload a schedule photo/file."
              : `Weekly schedule for ${classNameTitle}.`}
          </p>
        </div>

        {canModify && (
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            <label className="btn sc-btn-primary" style={{ cursor: "pointer" }}>
              {uploading
                ? uploadStage?.stage === "ai_thinking"
                  ? "AI is thinking…"
                  : uploadStage?.stage === "parsing"
                    ? "Parsing schedule…"
                    : "Reading file…"
                : "Upload Schedule Photo / File"}
              <input
                type="file"
                accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
                disabled={uploading}
                style={{ display: "none" }}
                onChange={onUploadFile}
              />
            </label>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                if (editorOpen && editingIndex === null) {
                  setEditorOpen(false);
                } else {
                  openNewCell("Monday", "09:00-10:00");
                }
              }}
            >
              {editorOpen && editingIndex === null ? "Cancel" : "+ Add Period"}
            </button>
          </div>
        )}
      </div>

      {uploading && (
        <div
          className="list-item row"
          role="status"
          aria-live="polite"
          style={{
            alignItems: "center",
            gap: "0.6rem",
            borderColor:
              uploadStage?.stage === "ai_thinking"
                ? "rgba(45, 212, 191, 0.55)"
                : "rgba(148, 163, 184, 0.35)",
            background:
              uploadStage?.stage === "ai_thinking"
                ? "rgba(20, 184, 166, 0.14)"
                : "rgba(148, 163, 184, 0.08)",
          }}
        >
          <span className="sc-btn-spinner" aria-hidden="true" />
          <strong>{uploadStage?.label ?? "Reading uploaded schedule…"}</strong>
        </div>
      )}

      {editorOpen && canModify && (
        <form
          className="list-item stack sc-enter"
          style={{ gap: "10px", padding: "14px" }}
          onSubmit={(e) => void handleSubmit(e)}
        >
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <strong>
              {editingIndex !== null ? "Edit Period" : "Add Class Period"} · {slotDay} · {slotTime}
            </strong>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setEditorOpen(false);
                setEditingIndex(null);
              }}
            >
              Cancel
            </button>
          </div>

          <div className="grid-2">
            <label className="sc-field">
              <span className="sc-field__label">Day</span>
              <select
                className="select sc-input"
                value={slotDay}
                onChange={(e) => setSlotDay(e.target.value)}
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
              <input
                type="text"
                className="input sc-input"
                placeholder="09:00-10:00"
                value={slotTime}
                onChange={(e) => setSlotTime(e.target.value)}
                required
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Subject</span>
              <input
                type="text"
                className="input sc-input"
                placeholder="Subject name & code (e.g. Machine Learning AI301)"
                value={slotSubject}
                onChange={(e) => setSlotSubject(e.target.value)}
                required
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Teacher &amp; Room (optional)</span>
              <div className="row" style={{ gap: "6px" }}>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="Teacher name"
                  value={slotTeacher}
                  onChange={(e) => setSlotTeacher(e.target.value)}
                />
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="Room / Lab"
                  value={slotRoom}
                  onChange={(e) => setSlotRoom(e.target.value)}
                />
              </div>
            </label>
          </div>

          <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
            {editingIndex !== null && (
              <button
                type="button"
                className="btn btn--danger"
                disabled={saving}
                onClick={() => void handleRemove()}
              >
                Remove Class
              </button>
            )}
            <button type="submit" className="btn sc-btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save Class"}
            </button>
          </div>
        </form>
      )}

      <div style={{ overflowX: "auto" }}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            minWidth: "740px",
            fontSize: "0.84rem",
          }}
        >
          <thead>
            <tr>
              <th
                style={{
                  textAlign: "left",
                  padding: "0.6rem",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                Time
              </th>
              {SCHEDULE_DAYS.map((day) => (
                <th
                  key={day}
                  style={{
                    textAlign: "left",
                    padding: "0.6rem",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  {day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {periodRows.map((slot) => (
              <tr
                key={slot.id}
                style={slot.isBreak ? { background: "rgba(94, 234, 212, 0.08)" } : undefined}
              >
                <td
                  style={{
                    padding: "0.6rem",
                    borderBottom: "1px solid var(--border)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {slot.label}
                </td>
                {slot.isBreak ? (
                  <td
                    colSpan={SCHEDULE_DAYS.length}
                    style={{
                      padding: "0.6rem",
                      borderBottom: "1px solid var(--border)",
                      textAlign: "center",
                      color: "#5eead4",
                      fontWeight: 600,
                    }}
                  >
                    Short Break (15 minutes)
                  </td>
                ) : (
                  SCHEDULE_DAYS.map((day) => {
                    const key = `${day}|${slot.id}`;
                    const item = indexedByCell.get(key);
                    return (
                      <td
                        key={key}
                        style={{
                          padding: "0.45rem",
                          borderBottom: "1px solid var(--border)",
                          verticalAlign: "top",
                        }}
                      >
                        {item ? (
                          canModify ? (
                            <button
                              type="button"
                              onClick={() => openEditCell(item)}
                              className="w-full text-left cursor-pointer rounded-lg px-2 py-1.5 transition-transform active:scale-[0.99]"
                              style={{
                                background: getSubjectTint(item.entry.subject).bg,
                                border: `1px solid ${getSubjectTint(item.entry.subject).border}`,
                              }}
                            >
                              <div className="font-semibold">{item.entry.subject}</div>
                              {(item.entry.teacherName || item.entry.room) && (
                                <div className="muted text-xs">
                                  {item.entry.teacherName ?? ""}
                                  {item.entry.teacherName && item.entry.room ? " · " : ""}
                                  {item.entry.room ?? ""}
                                </div>
                              )}
                            </button>
                          ) : (
                            <div
                              className="rounded-lg px-2 py-1.5"
                              style={{
                                background: getSubjectTint(item.entry.subject).bg,
                                border: `1px solid ${getSubjectTint(item.entry.subject).border}`,
                              }}
                            >
                              <div className="font-semibold">{item.entry.subject}</div>
                              {(item.entry.teacherName || item.entry.room) && (
                                <div className="muted text-xs">
                                  {item.entry.teacherName ?? ""}
                                  {item.entry.teacherName && item.entry.room ? " · " : ""}
                                  {item.entry.room ?? ""}
                                </div>
                              )}
                            </div>
                          )
                        ) : canModify ? (
                          <button
                            type="button"
                            className="btn btn--secondary"
                            style={{
                              width: "100%",
                              padding: "0.35rem",
                              fontSize: "0.75rem",
                              opacity: 0.78,
                            }}
                            onClick={() => openNewCell(day, slot.id)}
                          >
                            + Add Period
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: "0.78rem" }}>
                            —
                          </span>
                        )}
                      </td>
                    );
                  })
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
