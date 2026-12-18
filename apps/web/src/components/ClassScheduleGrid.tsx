"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type { ClassRoomDto } from "@smartcampus/contracts";
import type { ProgressStageEvent } from "../lib/api/client";
import {
  buildGridSpanLayout,
  buildPeriodRowsForEntries,
  buildSubjectTintMap,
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
  serverTimings,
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
  readonly serverTimings?: readonly CustomTimingRow[];
  readonly canModify: boolean;
  readonly uploading: boolean;
  readonly uploadStage?: ProgressStageEvent | null;
  readonly saving: boolean;
  readonly onUploadFile: (e: ChangeEvent<HTMLInputElement>) => void;
  readonly onSaveEntries: (
    nextEntries: ClassScheduleEntryPayload[],
    noticeMessage: string,
    nextTimings?: readonly CustomTimingRow[],
  ) => Promise<boolean>;
}) {
  const storageKey = `sc_custom_timings_class_${classId ?? classNameTitle}`;
  const [customRows, setCustomRows] = useState<CustomTimingRow[]>([]);

  useEffect(() => {
    if (serverTimings && serverTimings.length > 0) {
      setCustomRows([...serverTimings]);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(serverTimings));
        } catch {
          // Ignore storage errors
        }
      }
      return;
    }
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
  }, [storageKey, serverTimings]);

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

  // Inline double-click timing editor state ("" = closed, "__new__" = bottom new slot)
  const [inlineEditSlotId, setInlineEditSlotId] = useState<string | null>(null);
  const [inlineTimingText, setInlineTimingText] = useState("");
  const [inlineTimingError, setInlineTimingError] = useState<string | null>(null);

  const periodRows = buildPeriodRowsForEntries(entries, customRows);
  const visiblePeriodRows = periodRows.filter((s) => !s.id.startsWith("__hidden__"));
  const indexedItems: IndexedEntry[] = entries.map((entry, index) => ({
    index,
    day: entry.day,
    timeSlot: entry.timeSlot,
    entry,
  }));
  const spanLayout = buildGridSpanLayout(periodRows, indexedItems);
  const subjectTintMap = buildSubjectTintMap(entries.map((e) => e.subject));

  function openNewCell(day: string, timeSlot: string) {
    if (!canModify) return;
    setInlineEditSlotId(null);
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
    setInlineEditSlotId(null);
    setEditingIndex(target.index);
    setSlotDay(normalizeScheduleDay(target.entry.day));
    setSlotTime(normalizeScheduleTimeSlot(target.entry.timeSlot));
    setSlotSubject(target.entry.subject);
    setSlotTeacher(target.entry.teacherName ?? "");
    setSlotRoom(target.entry.room ?? "");
    setEditorOpen(true);
  }

  function startInlineTimingEdit(slotId: string) {
    if (!canModify) return;
    setEditorOpen(false);
    setInlineTimingError(null);
    setInlineEditSlotId(slotId);
    setInlineTimingText(slotId === "__new__" ? suggestNextSlotRange() : slotId);
  }

  function suggestNextSlotRange(): string {
    let latestEnd = 16 * 60;
    for (const r of visiblePeriodRows) {
      const range = parseSlotRangeMinutes(r.id);
      if (range && range[1] > latestEnd) latestEnd = range[1];
    }
    const startH = String(Math.floor(latestEnd / 60)).padStart(2, "0");
    const startM = String(latestEnd % 60).padStart(2, "0");
    const endTotal = Math.min(23 * 60 + 45, latestEnd + 60);
    const endH = String(Math.floor(endTotal / 60)).padStart(2, "0");
    const endM = String(endTotal % 60).padStart(2, "0");
    return `${startH}:${startM}-${endH}:${endM}`;
  }

  async function commitInlineTimingEdit() {
    if (!inlineEditSlotId) return;
    const oldId = inlineEditSlotId;
    const nextId = normalizeScheduleTimeSlot(inlineTimingText);
    const range = parseSlotRangeMinutes(nextId);
    if (!range) {
      setInlineTimingError("Use HH:MM-HH:MM (end > start)");
      return;
    }

    let updatedRows: CustomTimingRow[];
    if (oldId === "__new__") {
      const filteredCustom = customRows.filter((r) => r.id !== nextId);
      updatedRows = [...filteredCustom, { id: nextId }];
      persistCustomRows(updatedRows);
    } else {
      const existingSlot = visiblePeriodRows.find((s) => s.id === oldId);
      const filteredCustom = customRows.filter((r) => r.id !== oldId && r.id !== nextId);
      updatedRows = [
        ...filteredCustom,
        {
          id: nextId,
          ...(existingSlot?.isBreak ? { isBreak: true } : {}),
          replacedDefaultId: oldId,
        },
      ];
      persistCustomRows(updatedRows);

      const affected = entries.some((item) => normalizeScheduleTimeSlot(item.timeSlot) === oldId);
      if (affected && oldId !== nextId) {
        const remapped: ClassScheduleEntryPayload[] = [];
        const seen = new Set<string>();
        for (const item of entries) {
          const curSlot = normalizeScheduleTimeSlot(item.timeSlot);
          const nextSlot = curSlot === oldId ? nextId : curSlot;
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
          `Updated schedule timing ${oldId} → ${nextId} for ${classNameTitle}.`,
          updatedRows,
        );
      }
    }

    setInlineTimingError(null);
    setInlineEditSlotId(null);
  }

  async function handleRemoveTimingRow(slotId: string) {
    const filteredCustom = customRows.filter((r) => r.id !== slotId);
    const isDefault = [
      "09:00-10:00",
      "10:00-11:00",
      "11:00-11:15",
      "11:15-12:15",
      "12:15-13:15",
      "14:00-15:00",
      "15:00-16:00",
    ].includes(slotId);
    const nextCustom = isDefault
      ? [...filteredCustom, { id: `__hidden__${slotId}`, replacedDefaultId: slotId }]
      : filteredCustom;
    persistCustomRows(
      nextCustom.filter((r) => !r.id.startsWith("__hidden__") || r.replacedDefaultId),
    );

    const remainingEntries = entries
      .filter((item) => normalizeScheduleTimeSlot(item.timeSlot) !== slotId)
      .map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        subject: item.subject,
        room: item.room ?? null,
        teacherName: item.teacherName ?? null,
      }));
    if (remainingEntries.length !== entries.length) {
      await onSaveEntries(remainingEntries, `Removed ${slotId} time slot from ${classNameTitle}.`);
    }
    setInlineTimingError(null);
    setInlineEditSlotId(null);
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
              ? "Double-click any time to edit timings, click any cell to edit periods, or upload a schedule file."
              : `Weekly schedule for ${classNameTitle}.`}
          </p>
        </div>

        {canModify && (
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            <label className="btn sc-btn-primary" style={{ cursor: "pointer" }}>
              {uploading
                ? uploadStage?.stage === "ai_thinking"
                  ? "Analyzing data…"
                  : uploadStage?.stage === "parsing"
                    ? "Sorting schedule…"
                    : "Reading data…"
                : "Upload Schedule Photo / File"}
              <input
                type="file"
                accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
                disabled={uploading}
                style={{ display: "none" }}
                onChange={onUploadFile}
              />
            </label>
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
          <strong>{uploadStage?.label ?? "Reading data…"}</strong>
        </div>
      )}

      {editorOpen &&
        canModify &&
        (() => {
          const editorModal = (
            <div
              role="dialog"
              aria-modal="true"
              aria-label={editingIndex !== null ? "Edit Period" : "Add Class Period"}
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
                if (e.target === e.currentTarget) {
                  setEditorOpen(false);
                  setEditingIndex(null);
                }
              }}
            >
              <form
                className="card stack sc-enter"
                style={{
                  width: "100%",
                  maxWidth: "700px",
                  maxHeight: "90vh",
                  overflowY: "auto",
                  gap: "10px",
                  padding: "16px",
                }}
                onSubmit={(e) => void handleSubmit(e)}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between", alignItems: "center" }}
                >
                  <strong>
                    {editingIndex !== null ? "Edit Period" : "Add Class Period"} · {slotDay} ·{" "}
                    {slotTime}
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
                    <div className="row" style={{ gap: "6px", flexWrap: "nowrap" }}>
                      <input
                        type="time"
                        aria-label="Period start time"
                        className="input sc-input"
                        style={{ minWidth: 0, flex: 1 }}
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
                        style={{ minWidth: 0, flex: 1 }}
                        value={slotRange ? minsToInputTime(slotRange[1]) : "10:00"}
                        onChange={(e) => {
                          const startStr = slotRange ? minsToInputTime(slotRange[0]) : "09:00";
                          setSlotTime(`${startStr}-${e.target.value}`);
                        }}
                      />
                      <input
                        type="text"
                        className="input sc-input"
                        style={{ minWidth: 0, flex: 1.15 }}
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
                    <div className="row" style={{ gap: "6px", flexWrap: "nowrap" }}>
                      <input
                        type="text"
                        className="input sc-input"
                        style={{ minWidth: 0, flex: 1 }}
                        placeholder="Teacher name"
                        value={slotTeacher}
                        onChange={(e) => setSlotTeacher(e.target.value)}
                      />
                      <input
                        type="text"
                        className="input sc-input"
                        style={{ minWidth: 0, flex: 1 }}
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
            </div>
          );
          return typeof document !== "undefined"
            ? createPortal(editorModal, document.body)
            : editorModal;
        })()}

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
            {visiblePeriodRows.map((slot) => (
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
                  {canModify && inlineEditSlotId === slot.id ? (
                    <div className="stack gap-1">
                      <div className="flex flex-nowrap items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          aria-label={`Timing input for ${slot.id}`}
                          className="input sc-input !h-7 !min-h-7 w-[86px] !px-1.5 !py-0.5 text-[0.72rem] font-semibold"
                          value={inlineTimingText}
                          onChange={(e) => {
                            setInlineTimingText(e.target.value);
                            setInlineTimingError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void commitInlineTimingEdit();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setInlineEditSlotId(null);
                              setInlineTimingError(null);
                            }
                          }}
                          onBlur={() => void commitInlineTimingEdit()}
                        />
                        <button
                          type="button"
                          aria-label={`Remove ${slot.id} row`}
                          title="Remove timing row"
                          className="btn btn--danger !h-6 !min-h-6 !w-6 shrink-0 !rounded-md !p-0 text-xs leading-none"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => void handleRemoveTimingRow(slot.id)}
                        >
                          ×
                        </button>
                      </div>
                      {inlineTimingError && (
                        <span className="text-[0.68rem] text-rose-400">{inlineTimingError}</span>
                      )}
                    </div>
                  ) : canModify ? (
                    <span
                      role="button"
                      tabIndex={0}
                      aria-label={`Timing for ${slot.id}`}
                      title="Double-click to edit timing"
                      onDoubleClick={() => startInlineTimingEdit(slot.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") startInlineTimingEdit(slot.id);
                      }}
                      className="inline-block cursor-pointer rounded px-1.5 py-0.5 transition hover:bg-white/10"
                    >
                      {slot.label}
                    </span>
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
                    const tint = item ? getSubjectTint(item.entry.subject, subjectTintMap) : null;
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
                        {item && tint ? (
                          canModify ? (
                            <button
                              type="button"
                              onClick={() => openEditCell(item)}
                              className="w-full h-full text-left cursor-pointer rounded-lg px-2 py-1.5 transition-transform active:scale-[0.99]"
                              style={{
                                background: tint.bg,
                                border: `1px solid ${tint.border}`,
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
                                background: tint.bg,
                                border: `1px solid ${tint.border}`,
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
                            aria-label="Add Period"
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
            {canModify && (
              <tr>
                <td style={{ padding: "0.55rem 0.6rem" }}>
                  {inlineEditSlotId === "__new__" ? (
                    <div className="stack gap-1">
                      <div className="flex flex-nowrap items-center gap-1">
                        <input
                          type="text"
                          autoFocus
                          aria-label="New time slot timing"
                          className="input sc-input !h-7 !min-h-7 w-[86px] !px-1.5 !py-0.5 text-[0.72rem] font-semibold"
                          value={inlineTimingText}
                          placeholder="16:00-17:00"
                          onChange={(e) => {
                            setInlineTimingText(e.target.value);
                            setInlineTimingError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              void commitInlineTimingEdit();
                            } else if (e.key === "Escape") {
                              e.preventDefault();
                              setInlineEditSlotId(null);
                              setInlineTimingError(null);
                            }
                          }}
                          onBlur={() => void commitInlineTimingEdit()}
                        />
                        <button
                          type="button"
                          aria-label="Cancel new time slot"
                          className="btn btn--secondary !h-6 !min-h-6 !w-6 shrink-0 !rounded-md !p-0 text-xs leading-none"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setInlineEditSlotId(null);
                            setInlineTimingError(null);
                          }}
                        >
                          ×
                        </button>
                      </div>
                      {inlineTimingError && (
                        <span className="text-[0.68rem] text-rose-400">{inlineTimingError}</span>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                      onClick={() => startInlineTimingEdit("__new__")}
                    >
                      + Time Slot
                    </button>
                  )}
                </td>
                <td colSpan={SCHEDULE_DAYS.length} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
