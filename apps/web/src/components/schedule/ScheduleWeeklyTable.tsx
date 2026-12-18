"use client";

import { useState, type FormEvent } from "react";
import {
  buildGridSpanLayout,
  buildPeriodRowsForEntries,
  getSubjectTint,
  normalizeScheduleTimeSlot,
  parseSlotRangeMinutes,
  type CustomTimingRow,
  type PeriodSlot,
} from "../../lib/schedule-grid";
import { DAYS, type GridCell, type GridMap } from "../../lib/schedule-storage";

interface FlatGridEntry {
  readonly key: string;
  readonly day: string;
  readonly timeSlot: string;
  readonly cell: GridCell;
}

function minsToInputTime(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

export function ScheduleWeeklyTable({
  grid,
  customRows = [],
  animatingKeys,
  canEdit,
  isTeacher,
  onSelectSlot,
  onSaveTimingRow,
  onRemoveTimingRow,
}: {
  readonly grid: GridMap;
  readonly customRows?: readonly CustomTimingRow[];
  readonly animatingKeys: Record<string, boolean>;
  readonly canEdit: boolean;
  readonly isTeacher: boolean;
  readonly onSelectSlot: (day: string, slot: PeriodSlot, existingKey?: string) => void;
  readonly onSaveTimingRow?: (input: {
    oldId: string | null;
    newId: string;
    isBreak: boolean;
  }) => Promise<void>;
  readonly onRemoveTimingRow?: (slotId: string) => Promise<void>;
}) {
  const [timingOpen, setTimingOpen] = useState(false);
  const [editingTimingOldId, setEditingTimingOldId] = useState<string | null>(null);
  const [timingStart, setTimingStart] = useState("09:00");
  const [timingEnd, setTimingEnd] = useState("10:00");
  const [timingIsBreak, setTimingIsBreak] = useState(false);
  const [timingError, setTimingError] = useState<string | null>(null);

  const flatEntries: FlatGridEntry[] = Object.entries(grid).map(([key, cell]) => {
    const [day = "Monday", timeSlot = "09:00-10:00"] = key.split("|");
    return { key, day, timeSlot, cell };
  });

  const periodRows = buildPeriodRowsForEntries(flatEntries, customRows);
  const spanLayout = buildGridSpanLayout(periodRows, flatEntries);

  function openTimingEditor(existingSlot?: PeriodSlot) {
    if (!canEdit) return;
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
    setTimingOpen(true);
  }

  async function handleSubmitTiming(e: FormEvent) {
    e.preventDefault();
    setTimingError(null);
    const nextId = normalizeScheduleTimeSlot(`${timingStart}-${timingEnd}`);
    if (!parseSlotRangeMinutes(nextId)) {
      setTimingError("End time must be later than start time.");
      return;
    }
    if (onSaveTimingRow) {
      await onSaveTimingRow({
        oldId: editingTimingOldId,
        newId: nextId,
        isBreak: timingIsBreak,
      });
    }
    setTimingOpen(false);
    setEditingTimingOldId(null);
  }

  return (
    <section className="card stack" style={{ overflowX: "auto" }}>
      {canEdit && onSaveTimingRow && (
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <span className="muted text-xs">
            Click any Time cell to change period timings, or add a custom slot.
          </span>
          <button
            type="button"
            className="btn btn--secondary"
            style={{ fontSize: "0.8rem", padding: "0.35rem 0.7rem" }}
            onClick={() => openTimingEditor()}
          >
            + Time Slot
          </button>
        </div>
      )}

      {timingOpen && canEdit && (
        <form
          className="list-item stack sc-enter"
          style={{ gap: "10px", padding: "12px" }}
          onSubmit={(e) => void handleSubmitTiming(e)}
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
                setTimingOpen(false);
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
            {editingTimingOldId && onRemoveTimingRow && (
              <button
                type="button"
                className="btn btn--danger"
                onClick={async () => {
                  await onRemoveTimingRow(editingTimingOldId);
                  setTimingOpen(false);
                  setEditingTimingOldId(null);
                }}
              >
                Remove Time Row
              </button>
            )}
            <button type="submit" className="btn sc-btn-primary">
              Save Timing
            </button>
          </div>
        </form>
      )}

      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          minWidth: "780px",
          fontSize: "0.86rem",
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                textAlign: "left",
                padding: "0.65rem",
                borderBottom: "1px solid var(--border)",
              }}
            >
              Time
            </th>
            {DAYS.map((day) => (
              <th
                key={day}
                style={{
                  textAlign: "left",
                  padding: "0.65rem",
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
                    padding: "0.65rem",
                    borderBottom: "1px solid var(--border)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {canEdit && onSaveTimingRow ? (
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
                    colSpan={DAYS.length}
                    style={{
                      padding: "0.65rem",
                      borderBottom: "1px solid var(--border)",
                      textAlign: "center",
                      color: "#5eead4",
                      fontWeight: 600,
                    }}
                  >
                    Break
                  </td>
                ) : (
                  DAYS.map((day) => {
                    const key = `${day}|${slot.id}`;
                    const layout = spanLayout.get(key);
                    if (layout?.kind === "covered") {
                      return null;
                    }
                    const entry = layout?.kind === "entry" ? layout.item : null;
                    const rowSpan = layout?.kind === "entry" ? layout.rowSpan : 1;
                    const cell = entry?.cell ?? null;
                    const actualKey = entry?.key ?? key;
                    const isAnimating = Boolean(animatingKeys[actualKey]);
                    return (
                      <td
                        key={key}
                        rowSpan={rowSpan > 1 ? rowSpan : undefined}
                        style={{
                          padding: "0.5rem",
                          borderBottom: "1px solid var(--border)",
                          verticalAlign: "top",
                        }}
                      >
                        {cell ? (
                          <button
                            type="button"
                            onClick={() => onSelectSlot(day, slot, actualKey)}
                            className={`w-full h-full text-left rounded-lg px-2.5 py-2 transition-opacity ${canEdit ? "cursor-pointer hover:opacity-95" : "cursor-default"} ${isAnimating ? "sc-cell-apply-enter" : ""}`}
                            style={{
                              background: getSubjectTint(cell.subject).bg,
                              border: `1px solid ${getSubjectTint(cell.subject).border}`,
                              color: "inherit",
                            }}
                          >
                            {isTeacher ? (
                              <>
                                <div className="font-bold">{cell.teacher}</div>
                                <div className="mt-0.5 text-xs">{cell.subject}</div>
                                {rowSpan > 1 && entry ? (
                                  <div className="muted text-[0.72rem]">
                                    {normalizeScheduleTimeSlot(entry.timeSlot).replace("-", " – ")}
                                  </div>
                                ) : null}
                                {cell.room ? (
                                  <div className="muted text-[0.74rem]">{cell.room}</div>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <div className="font-semibold">{cell.subject}</div>
                                {rowSpan > 1 && entry ? (
                                  <div className="muted text-[0.72rem]">
                                    {normalizeScheduleTimeSlot(entry.timeSlot).replace("-", " – ")}
                                  </div>
                                ) : null}
                                <div className="muted text-xs">
                                  {cell.teacher}
                                  {cell.room ? ` · ${cell.room}` : ""}
                                </div>
                              </>
                            )}
                          </button>
                        ) : canEdit ? (
                          <button
                            type="button"
                            className="btn btn--secondary"
                            style={{
                              width: "100%",
                              padding: "0.35rem",
                              fontSize: "0.76rem",
                              opacity: 0.75,
                            }}
                            onClick={() => onSelectSlot(day, slot)}
                          >
                            {isTeacher ? "+ Free / Add Class" : "+ Add Period"}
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
    </section>
  );
}
