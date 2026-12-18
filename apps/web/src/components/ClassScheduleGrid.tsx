"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { ClassRoomDto } from "@smartcampus/contracts";
import type { ProgressStageEvent } from "../lib/api/client";
import {
  buildGridSpanLayout,
  buildPeriodRowsForEntries,
  getSubjectTint,
  normalizeScheduleDay,
  normalizeScheduleTimeSlot,
  parseSlotRangeMinutes,
  SCHEDULE_DAYS,
  type CustomTimingRow,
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
  readonly day: string;
  readonly timeSlot: string;
  readonly entry: ClassRoomDto["timetableEntries"][number];
}

function minsToInputTime(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

export function ClassScheduleGrid({
  classId,
  classNameTitle,
  entries,
  canModify,
  uploading,
  uploadStage,
  saving,
  onUploadFile,
  onSaveEntries,
}: {
  readonly classId?: string;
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
  const storageKey = `sc_custom_timings_class_${classId ?? classNameTitle}`;
  const [customRows, setCustomRows] = useState<CustomTimingRow[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as CustomTimingRow[];
        if (Array.isArray(parsed)) setCustomRows(parsed);
        return;
      }
    } catch {
      // Ignore storage errors
    }
    setCustomRows([]);
  }, [storageKey]);

  function persistCustomRows(next: CustomTimingRow[]) {
    setCustomRows(next);
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }

  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [slotDay, setSlotDay] = useState<string>("Monday");
  const [slotTime, setSlotTime] = useState<string>("09:00-10:00");
  const [slotSubject, setSlotSubject] = useState<string>("");
  const [slotTeacher, setSlotTeacher] = useState<string>("");
  const [slotRoom, setSlotRoom] = useState<string>("");

  // Timing-row editor state
  const [timingEditorOpen, setTimingEditorOpen] = useState(false);
  const [editingTimingOldId, setEditingTimingOldId] = useState<string | null>(null);
  const [timingStart, setTimingStart] = useState("09:00");
  const [timingEnd, setTimingEnd] = useState("10:00");
  const [timingIsBreak, setTimingIsBreak] = useState(false);
  const [timingError, setTimingError] = useState<string | null>(null);

  const periodRows = buildPeriodRowsForEntries(entries, customRows);
  const indexedItems: IndexedEntry[] = entries.map((entry, index) => ({
    index,
    day: entry.day,
    timeSlot: entry.timeSlot,
    entry,
  }));
  const spanLayout = buildGridSpanLayout(periodRows, indexedItems);

  function openNewCell(day: string, timeSlot: string) {
    if (!canModify) return;
    setTimingEditorOpen(false);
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
    setTimingEditorOpen(false);
    setEditingIndex(target.index);
    setSlotDay(normalizeScheduleDay(target.entry.day));
    setSlotTime(normalizeScheduleTimeSlot(target.entry.timeSlot));
    setSlotSubject(target.entry.subject);
    setSlotTeacher(target.entry.teacherName ?? "");
    setSlotRoom(target.entry.room ?? "");
    setEditorOpen(true);
  }

  function openTimingEditor(existingSlot?: { id: string; isBreak?: boolean }) {
    if (!canModify) return;
    setEditorOpen(false);
    setTimingError(null);
    if (existingSlot) {
      const range = parseSlotRangeMinutes(existingSlot.id);
      setEditingTimingOldId(existingSlot.id);
      setTimingStart(range ? minsToInputTime(range[0]) : "09:00");
      setTimingEnd(range ? minsToInputTime(range[1]) : "10:00");
      setTimingIsBreak(Boolean(existingSlot.isBreak));
    } else {
      setEditingTimingOldId(null);
      setTimingStart("15:50");
      setTimingEnd("16:30");
      setTimingIsBreak(false);
    }
    setTimingEditorOpen(true);
  }

  async function handleSaveTimingRow(e: FormEvent) {
    e.preventDefault();
    setTimingError(null);
    const nextId = normalizeScheduleTimeSlot(`${timingStart}-${timingEnd}`);
    const range = parseSlotRangeMinutes(nextId);
    if (!range) {
      setTimingError("End time must be later than start time.");
      return;
    }

    if (editingTimingOldId) {
      const filteredCustom = customRows.filter(
        (r) => r.id !== editingTimingOldId && r.id !== nextId,
      );
      const updatedCustom: CustomTimingRow[] = [
        ...filteredCustom,
        {
          id: nextId,
          ...(timingIsBreak ? { isBreak: true } : {}),
          replacedDefaultId: editingTimingOldId,
        },
      ];
      persistCustomRows(updatedCustom);

      const affected = entries.some(
        (item) => normalizeScheduleTimeSlot(item.timeSlot) === editingTimingOldId,
      );
      if (affected && editingTimingOldId !== nextId) {
        const remapped: ClassScheduleEntryPayload[] = [];
        const seen = new Set<string>();
        for (const item of entries) {
          const curSlot = normalizeScheduleTimeSlot(item.timeSlot);
          const nextSlot = curSlot === editingTimingOldId ? nextId : curSlot;
          const day = normalizeScheduleDay(item.day);
          const key = `${day}|${nextSlot}`;
          if (seen.has(key)) continue;
          seen.add(key);
          remapped.push({
            day,
            timeSlot: nextSlot,
            subject: item.subject,
            room: item.room ?? null,
            teacherName: item.teacherName ?? null,
          });
        }
        await onSaveEntries(
          remapped,
          `Updated schedule timing ${editingTimingOldId} → ${nextId} for ${classNameTitle}.`,
        );
      }
    } else {
      const filteredCustom = customRows.filter((r) => r.id !== nextId);
      persistCustomRows([
        ...filteredCustom,
        { id: nextId, ...(timingIsBreak ? { isBreak: true } : {}) },
      ]);
    }

    setTimingEditorOpen(false);
    setEditingTimingOldId(null);
  }

  async function handleRemoveTimingRow() {
    if (!editingTimingOldId) return;
    const filteredCustom = customRows.filter((r) => r.id !== editingTimingOldId);
    // Record replacedDefaultId if removing a built-in default slot so it hides cleanly
    const isDefault = [
      "09:00-10:00",
      "10:00-11:00",
      "11:00-11:15",
      "11:15-12:15",
      "12:15-13:15",
      "14:00-15:00",
      "15:00-16:00",
    ].includes(editingTimingOldId);
    const nextCustom = isDefault
      ? [
          ...filteredCustom,
          { id: "__hidden__" + editingTimingOldId, replacedDefaultId: editingTimingOldId },
        ]
      : filteredCustom;
    persistCustomRows(
      nextCustom.filter((r) => !r.id.startsWith("__hidden__") || r.replacedDefaultId),
    );

    const remainingEntries = entries
      .filter((item) => normalizeScheduleTimeSlot(item.timeSlot) !== editingTimingOldId)
      .map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        subject: item.subject,
        room: item.room ?? null,
        teacherName: item.teacherName ?? null,
      }));
    if (remainingEntries.length !== entries.length) {
      await onSaveEntries(
        remainingEntries,
        `Removed ${editingTimingOldId} time slot from ${classNameTitle}.`,
      );
    }
    setTimingEditorOpen(false);
    setEditingTimingOldId(null);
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

  const slotRange = parseSlotRangeMinutes(slotTime);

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
              ? "Click any cell to edit periods, click any time row to change timings, or upload a schedule photo/file."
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
            <button type="button" className="btn btn--secondary" onClick={() => openTimingEditor()}>
              + Time Slot
            </button>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                if (editorOpen && editingIndex === null) {
                  setEditorOpen(false);
                } else {
                  openNewCell("Monday", periodRows.find((r) => !r.isBreak)?.id ?? "09:00-10:00");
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

      {timingEditorOpen && canModify && (
        <form
          className="list-item stack sc-enter"
          style={{ gap: "10px", padding: "14px" }}
          onSubmit={(e) => void handleSaveTimingRow(e)}
        >
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <strong>
              {editingTimingOldId
                ? `Edit Row Timing · ${editingTimingOldId}`
                : "Add Custom Time Slot"}
            </strong>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                setTimingEditorOpen(false);
                setEditingTimingOldId(null);
              }}
            >
              Cancel
            </button>
          </div>

          <div className="grid-2">
            <label className="sc-field">
              <span className="sc-field__label">Start Time</span>
              <input
                type="text"
                className="input sc-input"
                placeholder="09:00 or 9:00 AM"
                value={timingStart}
                onChange={(e) => setTimingStart(e.target.value)}
                required
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">End Time</span>
              <input
                type="text"
                className="input sc-input"
                placeholder="10:00 or 10:00 AM"
                value={timingEnd}
                onChange={(e) => setTimingEnd(e.target.value)}
                required
              />
            </label>
          </div>

          <label className="row" style={{ gap: "8px", alignItems: "center" }}>
            <input
              type="checkbox"
              checked={timingIsBreak}
              onChange={(e) => setTimingIsBreak(e.target.checked)}
            />
            <span className="text-sm">Mark this row as a break</span>
          </label>

          {timingError && <div className="sc-alert sc-alert--error">{timingError}</div>}

          <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
            {editingTimingOldId && (
              <button
                type="button"
                className="btn btn--danger"
                disabled={saving}
                onClick={() => void handleRemoveTimingRow()}
              >
                Remove Time Row
              </button>
            )}
            <button type="submit" className="btn sc-btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save Timing"}
            </button>
          </div>
        </form>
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
              <div className="row" style={{ gap: "6px" }}>
                <input
                  type="time"
                  aria-label="Period start time"
                  className="input sc-input"
                  value={slotRange ? minsToInputTime(slotRange[0]) : "09:00"}
                  onChange={(e) => {
                    const endStr = slotRange ? minsToInputTime(slotRange[1]) : "10:00";
                    setSlotTime(`${e.target.value}-${endStr}`);
                  }}
                />
                <input
                  type="time"
                  aria-label="Period end time"
                  className="input sc-input"
                  value={slotRange ? minsToInputTime(slotRange[1]) : "10:00"}
                  onChange={(e) => {
                    const startStr = slotRange ? minsToInputTime(slotRange[0]) : "09:00";
                    setSlotTime(`${startStr}-${e.target.value}`);
                  }}
                />
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="09:00-10:00"
                  value={slotTime}
                  onChange={(e) => setSlotTime(e.target.value)}
                  required
                />
              </div>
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
            borderCollapse: "separate",
            borderSpacing: "6px 0",
            minWidth: "860px",
            fontSize: "0.83rem",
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
            {periodRows
              .filter((s) => !s.id.startsWith("__hidden__"))
              .map((slot) => (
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
                    {canModify ? (
                      <button
                        type="button"
                        aria-label={`Edit timing for ${slot.id}`}
                        title="Click to edit start and end timing"
                        className="cursor-pointer rounded px-1.5 py-0.5 text-left transition hover:bg-white/10"
                        onClick={() => openTimingEditor(slot)}
                      >
                        {slot.label}
                      </button>
                    ) : (
                      slot.label
                    )}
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
                      Break
                    </td>
                  ) : (
                    SCHEDULE_DAYS.map((day) => {
                      const key = `${day}|${slot.id}`;
                      const layout = spanLayout.get(key);
                      if (layout?.kind === "covered") {
                        return null;
                      }
                      const item = layout?.kind === "entry" ? layout.item : null;
                      const rowSpan = layout?.kind === "entry" ? layout.rowSpan : 1;
                      return (
                        <td
                          key={key}
                          rowSpan={rowSpan > 1 ? rowSpan : undefined}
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
                                className="w-full h-full text-left cursor-pointer rounded-lg px-2 py-1.5 transition-transform active:scale-[0.99]"
                                style={{
                                  background: getSubjectTint(item.entry.subject).bg,
                                  border: `1px solid ${getSubjectTint(item.entry.subject).border}`,
                                }}
                              >
                                <div className="font-semibold">{item.entry.subject}</div>
                                {rowSpan > 1 && (
                                  <div className="muted text-[0.72rem] whitespace-nowrap">
                                    {normalizeScheduleTimeSlot(item.entry.timeSlot).replace(
                                      "-",
                                      " – ",
                                    )}
                                  </div>
                                )}
                                {item.entry.teacherName ? (
                                  <div className="muted text-xs">{item.entry.teacherName}</div>
                                ) : null}
                                {item.entry.room ? (
                                  <div className="muted text-[0.72rem]">{item.entry.room}</div>
                                ) : null}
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
                                {rowSpan > 1 && (
                                  <div className="muted text-[0.72rem] whitespace-nowrap">
                                    {normalizeScheduleTimeSlot(item.entry.timeSlot).replace(
                                      "-",
                                      " – ",
                                    )}
                                  </div>
                                )}
                                {item.entry.teacherName ? (
                                  <div className="muted text-xs">{item.entry.teacherName}</div>
                                ) : null}
                                {item.entry.room ? (
                                  <div className="muted text-[0.72rem]">{item.entry.room}</div>
                                ) : null}
                              </div>
                            )
                          ) : canModify ? (
                            <button
                              type="button"
                              aria-label="+ Add Period"
                              className="btn btn--secondary w-full !min-h-8 !px-2 !py-1 text-xs opacity-80"
                              onClick={() => openNewCell(day, slot.id)}
                            >
                              + Add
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
