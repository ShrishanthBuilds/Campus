"use client";

import { getSubjectTint, type PeriodSlot } from "../../lib/schedule-grid";
import { DAYS, PERIOD_SLOTS, type GridMap } from "../../lib/schedule-storage";

export function ScheduleWeeklyTable({
  grid,
  animatingKeys,
  canEdit,
  isTeacher,
  onSelectSlot,
}: {
  readonly grid: GridMap;
  readonly animatingKeys: Record<string, boolean>;
  readonly canEdit: boolean;
  readonly isTeacher: boolean;
  readonly onSelectSlot: (day: string, slot: PeriodSlot) => void;
}) {
  return (
    <section className="card" style={{ overflowX: "auto" }}>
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
          {PERIOD_SLOTS.map((slot) => (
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
                {slot.label}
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
                  Short Break (15 minutes)
                </td>
              ) : (
                DAYS.map((day) => {
                  const key = `${day}|${slot.id}`;
                  const cell = grid[key];
                  const isAnimating = Boolean(animatingKeys[key]);
                  return (
                    <td
                      key={key}
                      style={{
                        padding: "0.5rem",
                        borderBottom: "1px solid var(--border)",
                        verticalAlign: "top",
                      }}
                    >
                      {cell ? (
                        <button
                          type="button"
                          onClick={() => onSelectSlot(day, slot)}
                          className={`w-full text-left rounded-lg px-2.5 py-2 transition-opacity ${canEdit ? "cursor-pointer hover:opacity-95" : "cursor-default"} ${isAnimating ? "sc-cell-apply-enter" : ""}`}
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
                              {cell.room ? (
                                <div className="muted text-[0.74rem]">{cell.room}</div>
                              ) : null}
                            </>
                          ) : (
                            <>
                              <div className="font-semibold">{cell.subject}</div>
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
