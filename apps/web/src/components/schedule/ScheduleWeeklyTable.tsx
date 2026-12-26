"use client";

import { useState } from "react";
import {
  buildGridSpanLayout,
  buildPeriodRowsForEntries,
  buildSubjectTintMap,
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
  const [inlineEditSlotId, setInlineEditSlotId] = useState<string | null>(null);
  const [inlineTimingText, setInlineTimingText] = useState("");
  const [inlineTimingError, setInlineTimingError] = useState<string | null>(null);

  const flatEntries: FlatGridEntry[] = Object.entries(grid).map(([key, cell]) => {
    const [day = "Monday", timeSlot = "09:00-10:00"] = key.split("|");
    return { key, day, timeSlot, cell };
  });

  const periodRows = buildPeriodRowsForEntries(flatEntries, customRows);
  const visiblePeriodRows = periodRows.filter((s) => !s.id.startsWith("__hidden__"));
  const spanLayout = buildGridSpanLayout(periodRows, flatEntries);
  const subjectTintMap = buildSubjectTintMap(flatEntries.map((e) => e.cell.subject));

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

  function startInlineTimingEdit(slotId: string) {
    if (!canEdit || !onSaveTimingRow) return;
    setInlineTimingError(null);
    setInlineEditSlotId(slotId);
    setInlineTimingText(slotId === "__new__" ? suggestNextSlotRange() : slotId);
  }

  async function commitInlineTimingEdit() {
    if (!inlineEditSlotId || !onSaveTimingRow) return;
    const oldId = inlineEditSlotId;
    const nextId = normalizeScheduleTimeSlot(inlineTimingText);
    if (!parseSlotRangeMinutes(nextId)) {
      setInlineTimingError("Use HH:MM-HH:MM (end > start)");
      return;
    }
    const existingSlot = oldId === "__new__" ? null : visiblePeriodRows.find((s) => s.id === oldId);
    await onSaveTimingRow({
      oldId: oldId === "__new__" ? null : oldId,
      newId: nextId,
      isBreak: Boolean(existingSlot?.isBreak),
    });
    setInlineTimingError(null);
    setInlineEditSlotId(null);
  }

  return (
    <section
      className="card stack"
      style={{
        overflowX: "auto",
        padding: "10px 14px",
      }}
    >
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          minWidth: "680px",
          fontSize: "0.78rem",
        }}
      >
        <thead>
          <tr>
            <th
              style={{
                textAlign: "left",
                padding: "0.45rem 0.5rem",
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
                  padding: "0.45rem 0.5rem",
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
                  padding: "0.4rem 0.5rem",
                  borderBottom: "1px solid var(--border)",
                  fontWeight: 600,
                  whiteSpace: "nowrap",
                }}
              >
                {canEdit && onSaveTimingRow && inlineEditSlotId === slot.id ? (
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
                      {onRemoveTimingRow && (
                        <button
                          type="button"
                          aria-label={`Remove ${slot.id} row`}
                          title="Remove timing row"
                          className="btn btn--danger !h-6 !min-h-6 !w-6 shrink-0 !rounded-md !p-0 text-xs leading-none"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={async () => {
                            await onRemoveTimingRow(slot.id);
                            setInlineTimingError(null);
                            setInlineEditSlotId(null);
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                    {inlineTimingError && (
                      <span className="text-[0.68rem] text-rose-400">{inlineTimingError}</span>
                    )}
                  </div>
                ) : canEdit && onSaveTimingRow ? (
                  <span
                    role="button"
                    tabIndex={0}
                    aria-label={`Timing for ${slot.id}`}
                    title="Double-click to edit timing"
                    onDoubleClick={() => startInlineTimingEdit(slot.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") startInlineTimingEdit(slot.id);
                    }}
                    className="inline-block cursor-pointer rounded px-1.5 py-0.5 transition hover:bg-[var(--surface-muted)]"
                  >
                    {slot.label}
                  </span>
                ) : (
                  slot.label
                )}
              </td>
              {slot.isBreak ? (
                <td
                  colSpan={DAYS.length}
                  style={{
                    padding: "0.4rem 0.5rem",
                    borderBottom: "1px solid var(--border)",
                    textAlign: "center",
                    color: "var(--accent)",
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
                  const tint = cell ? getSubjectTint(cell.subject, subjectTintMap) : null;
                  return (
                    <td
                      key={key}
                      rowSpan={rowSpan > 1 ? rowSpan : undefined}
                      style={{
                        padding: "0.35rem 0.45rem",
                        borderBottom: "1px solid var(--border)",
                        verticalAlign: "top",
                      }}
                    >
                      {cell && tint ? (
                        <button
                          type="button"
                          onClick={() => onSelectSlot(day, slot, actualKey)}
                          className={`w-full h-full text-left rounded-lg px-2.5 py-2 transition-opacity ${canEdit ? "cursor-pointer hover:opacity-95" : "cursor-default"} ${isAnimating ? "sc-cell-apply-enter" : ""}`}
                          style={{
                            background: tint.bg,
                            border: `1px solid ${tint.border}`,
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
          {canEdit && onSaveTimingRow && (
            <tr>
              <td style={{ padding: "0.55rem 0.65rem" }}>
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
              <td colSpan={DAYS.length} />
            </tr>
          )}
        </tbody>
      </table>
    </section>
  );
}
