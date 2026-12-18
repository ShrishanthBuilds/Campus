"use client";

import { useEffect, useMemo, useState } from "react";
import type {
  AssignmentDto,
  ClassMessageDto,
  ClassRoomDto,
  EventDto,
  LibraryResourceDto,
  UserRole,
} from "@smartcampus/contracts";
import {
  BookOpen,
  Calendar,
  ClipboardList,
  Clock,
  MessageSquare,
  Sparkles,
  Users,
} from "lucide-react";
import { getSubjectTint } from "../../lib/schedule-grid";
import { formatCountdownLabel, resolveRealCurrentAndNext } from "../../lib/schedule-next";

export type ClassroomJumpTarget = "room" | "notes" | "schedule" | "events" | "assignments" | "chat";

export interface ClassroomEnvironmentProps {
  readonly selectedClass: ClassRoomDto;
  readonly currentUserId: string;
  readonly currentUserName?: string;
  readonly currentUserRole: UserRole;
  readonly notes: readonly LibraryResourceDto[];
  readonly events: readonly EventDto[];
  readonly assignments: readonly AssignmentDto[];
  readonly messages: readonly ClassMessageDto[];
  readonly onNavigateTab: (tab: ClassroomJumpTarget) => void;
  readonly onOpenAiAssistant?: () => void;
  /** Optional simulated clock override (e.g. for /explore classroom simulator). */
  readonly clockOverride?: Date;
  /** Optional banner note shown only in interactive preview sandbox. */
  readonly isSimulation?: boolean;
}

export function ClassroomEnvironment({
  selectedClass,
  currentUserId,
  currentUserName,
  currentUserRole,
  notes,
  events,
  assignments,
  messages,
  onNavigateTab,
  onOpenAiAssistant,
  clockOverride,
  isSimulation = false,
}: ClassroomEnvironmentProps) {
  const [liveNow, setLiveNow] = useState<Date>(() => clockOverride ?? new Date());
  const [boardFocusMode, setBoardFocusMode] = useState(false);
  const [handRaised, setHandRaised] = useState(false);

  useEffect(() => {
    if (clockOverride) {
      setLiveNow(clockOverride);
      return;
    }
    setLiveNow(new Date());
    const timer = window.setInterval(() => setLiveNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [clockOverride]);

  const classSchedule = useMemo(
    () =>
      resolveRealCurrentAndNext({
        role: currentUserRole,
        classes: [selectedClass],
        now: liveNow,
      }),
    [currentUserRole, selectedClass, liveNow],
  );

  const activePeriod = classSchedule.current;
  const nextPeriod = classSchedule.next;
  const activeTint = activePeriod
    ? getSubjectTint(activePeriod.subject)
    : nextPeriod
      ? getSubjectTint(nextPeriod.subject)
      : null;

  const upcomingEvents = useMemo(() => {
    const t = liveNow.getTime();
    return events.filter((e) => new Date(e.startsAt).getTime() >= t - 60 * 60 * 1000).slice(0, 3);
  }, [events, liveNow]);

  const openAssignments = useMemo(
    () => assignments.filter((a) => a.status === "active").slice(0, 3),
    [assignments],
  );

  const latestNotes = useMemo(() => notes.slice(0, 3), [notes]);
  const latestMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const subjectChips =
    selectedClass.classSubjects && selectedClass.classSubjects.length > 0
      ? selectedClass.classSubjects
      : [...new Set(selectedClass.timetableEntries.map((e) => e.subject).filter(Boolean))].slice(
          0,
          8,
        );

  // Organize real members into classroom desks: teachers/CRs see full roster;
  // students see public peers, appointed CR, and their own occupied desk.
  const studentDesks = useMemo(() => {
    if (selectedClass.classMembers.length > 0) {
      return selectedClass.classMembers;
    }
    const list: Array<{ id: string; name: string; isCr: boolean }> = [];
    const seen = new Set<string>();
    if (selectedClass.cr) {
      seen.add(selectedClass.cr.id);
      list.push({
        id: selectedClass.cr.id,
        name: selectedClass.cr.displayName,
        isCr: true,
      });
    }
    for (const pm of selectedClass.publicMembers) {
      if (seen.has(pm.id)) continue;
      seen.add(pm.id);
      list.push({ id: pm.id, name: pm.name, isCr: false });
    }
    if (currentUserRole !== "teacher" && currentUserRole !== "admin" && !seen.has(currentUserId)) {
      list.unshift({
        id: currentUserId,
        name: currentUserName?.trim() || "Your Desk",
        isCr: selectedClass.cr?.id === currentUserId,
      });
    }
    return list;
  }, [
    selectedClass.classMembers,
    selectedClass.cr,
    selectedClass.publicMembers,
    currentUserRole,
    currentUserId,
    currentUserName,
  ]);
  const totalJoinedCount =
    selectedClass.memberCount ?? Math.max(studentDesks.length, selectedClass.publicMembers.length);

  return (
    <div className="stack" style={{ gap: "14px" }} aria-label="Classroom Environment">
      {/* 1. Front of Classroom: Digital Chalkboard / Smartboard */}
      <section
        className="card stack"
        style={{
          gap: "12px",
          background:
            "linear-gradient(155deg, rgba(13, 38, 34, 0.94) 0%, rgba(15, 25, 38, 0.96) 100%)",
          color: "#ecfdf5",
          border: activeTint
            ? `2px solid ${activeTint.border}`
            : "2px solid rgba(52, 211, 153, 0.35)",
          boxShadow: "inset 0 0 32px rgba(16, 185, 129, 0.08), 0 10px 28px rgba(0, 0, 0, 0.22)",
        }}
      >
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div className="row" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              className={`badge ${activePeriod ? "badge--ok" : "badge--pending"}`}
              style={{
                background: activePeriod ? "rgba(16, 185, 129, 0.22)" : "rgba(255, 255, 255, 0.12)",
                color: "#ecfdf5",
                borderColor: "rgba(110, 231, 183, 0.45)",
              }}
            >
              {activePeriod
                ? "● IN SESSION"
                : nextPeriod
                  ? "NEXT PERIOD IN ROOM"
                  : isSimulation
                    ? "CLASSROOM SMARTBOARD"
                    : "OPEN CLASSROOM"}
            </span>
            <span style={{ fontSize: "0.82rem", opacity: 0.88 }}>
              <Clock className="inline h-3.5 w-3.5 mr-1" aria-hidden="true" />
              {liveNow.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              {selectedClass.semesterLabel ? ` · ${selectedClass.semesterLabel}` : ""}
              {selectedClass.branchName ? ` · ${selectedClass.branchName}` : ""}
            </span>
          </div>

          <div className="row" style={{ gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
              style={{
                background: "rgba(255,255,255,0.08)",
                color: "#ecfdf5",
                borderColor: "rgba(255,255,255,0.22)",
              }}
              onClick={() => setBoardFocusMode((v) => !v)}
            >
              {boardFocusMode ? "Show Full Room" : "Board Focus"}
            </button>
            {onOpenAiAssistant && (
              <button
                type="button"
                className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                style={{
                  background: "rgba(20, 184, 166, 0.2)",
                  color: "#ccfbf1",
                  borderColor: "rgba(94, 234, 212, 0.45)",
                }}
                onClick={onOpenAiAssistant}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Ask Room AI
              </button>
            )}
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
            gap: "12px",
            alignItems: "stretch",
          }}
        >
          {/* Current / Next Lecture Chalkboard Slate */}
          <div
            className="stack"
            style={{
              gap: "6px",
              padding: "12px 14px",
              borderRadius: "12px",
              background: "rgba(255, 255, 255, 0.05)",
              border: "1px dashed rgba(255, 255, 255, 0.2)",
            }}
          >
            <span
              style={{
                fontSize: "0.72rem",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                opacity: 0.78,
                fontWeight: 700,
              }}
            >
              {activePeriod
                ? "Current Lecture on Board"
                : nextPeriod
                  ? "Up Next on Board"
                  : "Today's Chalkboard"}
            </span>
            {activePeriod ? (
              <>
                <strong style={{ fontSize: "1.18rem", lineHeight: 1.25 }}>
                  {activePeriod.subject}
                </strong>
                <div style={{ fontSize: "0.84rem", opacity: 0.9 }}>
                  {activePeriod.timeLabel}
                  {activePeriod.room ? ` · Room ${activePeriod.room}` : ""}
                  {activePeriod.minutesRemaining
                    ? ` · Bell in ${activePeriod.minutesRemaining}m`
                    : ""}
                </div>
                <div
                  aria-label="Class period progress"
                  style={{
                    height: "6px",
                    borderRadius: "999px",
                    background: "rgba(255,255,255,0.16)",
                    overflow: "hidden",
                    marginTop: "4px",
                  }}
                >
                  <div
                    style={{
                      width: `${activePeriod.progressPercent ?? 25}%`,
                      height: "100%",
                      background: "#34d399",
                      borderRadius: "999px",
                    }}
                  />
                </div>
              </>
            ) : nextPeriod ? (
              <>
                <strong style={{ fontSize: "1.12rem", lineHeight: 1.25 }}>
                  {nextPeriod.subject}
                </strong>
                <div style={{ fontSize: "0.84rem", opacity: 0.9 }}>
                  {nextPeriod.dayShort} · {nextPeriod.timeLabel}
                  {nextPeriod.startsInMinutes
                    ? ` (${formatCountdownLabel(nextPeriod.startsInMinutes)})`
                    : ""}
                  {nextPeriod.room ? ` · Room ${nextPeriod.room}` : ""}
                </div>
              </>
            ) : (
              <div style={{ fontSize: "0.86rem", opacity: 0.86 }}>
                No periods set on the board yet for {selectedClass.name}. Open{" "}
                <button
                  type="button"
                  onClick={() => onNavigateTab("schedule")}
                  style={{
                    background: "none",
                    border: "none",
                    color: "#5eead4",
                    textDecoration: "underline",
                    cursor: "pointer",
                    padding: 0,
                    font: "inherit",
                  }}
                >
                  Schedule
                </button>{" "}
                to upload or add weekly periods.
              </div>
            )}

            {subjectChips.length > 0 && (
              <div className="row" style={{ gap: "6px", flexWrap: "wrap", marginTop: "4px" }}>
                {subjectChips.slice(0, 5).map((subj) => (
                  <span
                    key={subj}
                    className="badge"
                    style={{
                      fontSize: "0.7rem",
                      background: "rgba(255,255,255,0.09)",
                      color: "#e2e8f0",
                      borderColor: "rgba(255,255,255,0.18)",
                    }}
                  >
                    {subj}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Right Smartboard Notice Tray */}
          <div
            className="stack"
            style={{
              gap: "8px",
              padding: "12px 14px",
              borderRadius: "12px",
              background: "rgba(255, 255, 255, 0.05)",
              border: "1px solid rgba(255, 255, 255, 0.14)",
            }}
          >
            <span
              style={{
                fontSize: "0.72rem",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                opacity: 0.78,
                fontWeight: 700,
              }}
            >
              Pinned on Classroom Board
            </span>
            <div className="stack" style={{ gap: "6px", fontSize: "0.82rem" }}>
              <button
                type="button"
                onClick={() => onNavigateTab("assignments")}
                className="row"
                style={{
                  justifyContent: "space-between",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: "8px",
                  padding: "6px 10px",
                  color: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>
                  <ClipboardList className="inline h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  {openAssignments[0]
                    ? `Due: ${openAssignments[0].title}`
                    : "No active assignments due"}
                </span>
                <span style={{ opacity: 0.75 }}>{assignments.length}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab("notes")}
                className="row"
                style={{
                  justifyContent: "space-between",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: "8px",
                  padding: "6px 10px",
                  color: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>
                  <BookOpen className="inline h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  {latestNotes[0]
                    ? `Latest note: ${latestNotes[0].generatedName ?? latestNotes[0].originalName}`
                    : "Open class notes shelf"}
                </span>
                <span style={{ opacity: 0.75 }}>{selectedClass.fileCount ?? notes.length}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab("events")}
                className="row"
                style={{
                  justifyContent: "space-between",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid rgba(255,255,255,0.12)",
                  borderRadius: "8px",
                  padding: "6px 10px",
                  color: "inherit",
                  cursor: "pointer",
                  textAlign: "left",
                }}
              >
                <span>
                  <Calendar className="inline h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                  {upcomingEvents[0]
                    ? `Event: ${upcomingEvents[0].title}`
                    : "Check classroom events board"}
                </span>
                <span style={{ opacity: 0.75 }}>{selectedClass.eventCount ?? events.length}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {!boardFocusMode && (
        <>
          {/* 2. Front Podium Row: Teacher Podium + CR Leadership Desk */}
          <div className="grid-2" style={{ gap: "12px" }}>
            <section
              className="list-item stack"
              style={{
                gap: "8px",
                borderTop: "3px solid #1d9bf0",
                background: "var(--surface)",
              }}
              aria-label="Teacher Podium"
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <strong style={{ fontSize: "0.88rem" }}>Teacher Podium</strong>
                <span className="badge badge--ok" style={{ fontSize: "0.7rem" }}>
                  Faculty Lead
                </span>
              </div>
              {selectedClass.teachers.length > 0 ? (
                <div className="stack" style={{ gap: "4px" }}>
                  {selectedClass.teachers.map((t) => (
                    <div key={t.id} className="row" style={{ alignItems: "center", gap: "6px" }}>
                      <span style={{ fontWeight: 600, fontSize: "0.9rem" }}>{t.displayName}</span>
                      <span
                        aria-label="Verified teacher"
                        title="Verified Teacher"
                        className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#1d9bf0] text-[10px] font-extrabold text-white"
                      >
                        ✓
                      </span>
                      {t.isOwner && (
                        <span className="muted" style={{ fontSize: "0.74rem" }}>
                          (Class Teacher)
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <span className="muted" style={{ fontSize: "0.84rem" }}>
                  No faculty assigned yet.
                </span>
              )}
              <div className="row" style={{ gap: "8px", flexWrap: "wrap", marginTop: "2px" }}>
                <button
                  type="button"
                  className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                  onClick={() => onNavigateTab("schedule")}
                >
                  Class Schedule
                </button>
                <button
                  type="button"
                  className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                  onClick={() => onNavigateTab("assignments")}
                >
                  Assignments
                </button>
              </div>
            </section>

            <section
              className="list-item stack"
              style={{
                gap: "8px",
                borderTop: "3px solid #14b8a6",
                background: "var(--surface)",
              }}
              aria-label="Class Representative Desk and Live Chat"
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <strong style={{ fontSize: "0.88rem" }}>CR Desk &amp; Discussion</strong>
                <span className="badge" style={{ fontSize: "0.7rem" }}>
                  {selectedClass.cr ? `CR: ${selectedClass.cr.displayName}` : "Student Leadership"}
                </span>
              </div>
              <div className="muted" style={{ fontSize: "0.82rem", minHeight: "36px" }}>
                {latestMessage
                  ? `${latestMessage.senderName}: "${latestMessage.body.slice(0, 90)}${
                      latestMessage.body.length > 90 ? "…" : ""
                    }"`
                  : "Quiet classroom right now — start a discussion in Class Chat."}
              </div>
              <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn sc-btn-primary !min-h-8 !px-3 !py-1 text-xs"
                  onClick={() => onNavigateTab("chat")}
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                  Open Class Chat
                </button>
                <button
                  type="button"
                  className={`btn ${handRaised ? "badge--ok" : "btn--secondary"} !min-h-8 !px-2.5 !py-1 text-xs`}
                  onClick={() => setHandRaised((v) => !v)}
                >
                  {handRaised ? "✋ Hand Raised" : "✋ Raise Hand"}
                </button>
              </div>
            </section>
          </div>

          {/* 3. Classroom Seating / Student Benches */}
          <section
            className="list-item stack"
            style={{ gap: "10px" }}
            aria-label="Classroom Seating Benches"
          >
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div className="row" style={{ alignItems: "center", gap: "8px" }}>
                <Users className="h-4 w-4 text-teal-400" aria-hidden="true" />
                <strong style={{ fontSize: "0.9rem" }}>Classroom Desks</strong>
              </div>
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                {totalJoinedCount} member{totalJoinedCount === 1 ? "" : "s"} in room
              </span>
            </div>

            {studentDesks.length > 0 ? (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
                  gap: "8px",
                }}
              >
                {studentDesks.slice(0, 12).map((member, index) => {
                  const isSelf = member.id === currentUserId;
                  return (
                    <div
                      key={member.id}
                      style={{
                        padding: "8px 10px",
                        borderRadius: "10px",
                        border: isSelf
                          ? "1.5px solid rgba(20, 184, 166, 0.7)"
                          : "1px solid var(--border)",
                        background: isSelf
                          ? "rgba(20, 184, 166, 0.1)"
                          : "rgba(255, 255, 255, 0.02)",
                      }}
                    >
                      <div
                        className="row"
                        style={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <span className="muted" style={{ fontSize: "0.68rem", fontWeight: 700 }}>
                          Desk {index + 1}
                        </span>
                        {member.isCr ? (
                          <span className="badge badge--ok" style={{ fontSize: "0.65rem" }}>
                            CR
                          </span>
                        ) : isSelf ? (
                          <span className="badge" style={{ fontSize: "0.65rem" }}>
                            You
                          </span>
                        ) : null}
                      </div>
                      <div
                        style={{
                          fontWeight: 600,
                          fontSize: "0.84rem",
                          marginTop: "2px",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {member.name}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                Share the Student Invite QR so classmates take their desks in this classroom.
              </div>
            )}

            {studentDesks.length > 12 && (
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                + {studentDesks.length - 12} more students seated in this class.
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
