"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { UserRole } from "@smartcampus/contracts";
import {
  fetchClasses,
  fetchCurrentAndNextClass,
  fetchTimetable,
  getProfileOverride,
} from "../lib/api";
import { getSubjectTint } from "../lib/schedule-grid";
import {
  formatCountdownLabel,
  resolveRealCurrentAndNext,
  type RealScheduleResolution,
} from "../lib/schedule-next";

type HeroRoleKey = "admin" | "teacher" | "cr" | "student";

const ROLE_HERO_CONFIG: Record<HeroRoleKey, { readonly roleTitle: string }> = {
  admin: { roleTitle: "Admin" },
  teacher: { roleTitle: "Teacher" },
  cr: { roleTitle: "CR" },
  student: { roleTitle: "Student" },
};

interface GridCell {
  readonly subject: string;
  readonly teacher: string;
  readonly room?: string;
}

const PREVIEW_STUDENT_GRID: Record<string, GridCell> = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "Prof. Ananya Rao",
    room: "AIML 301",
  },
  "Monday|10:00-11:00": {
    subject: "Data Structures & Algorithms (CS302)",
    teacher: "Dr. Vikram Menon",
    room: "AIML 301",
  },
  "Tuesday|09:00-10:00": {
    subject: "Linear Algebra & Stats (MA301)",
    teacher: "Prof. Meera Iyer",
    room: "Room 204",
  },
};

const PREVIEW_TEACHER_GRID: Record<string, GridCell> = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "AIML · Sem 3",
    room: "AIML 301",
  },
  "Tuesday|10:00-11:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "CSE · Sem 3",
    room: "CSE 202",
  },
};

function resolvePreviewResolution(role: UserRole, userId?: string): RealScheduleResolution {
  if (typeof window === "undefined") {
    return { current: null, next: null, upcoming: [], totalSlots: 0 };
  }
  let grid: Record<string, GridCell>;
  try {
    if (role === "teacher") {
      const raw = window.localStorage.getItem(
        `sc_preview_timetable_teacher_${userId || "default"}`,
      );
      grid = raw ? (JSON.parse(raw) as Record<string, GridCell>) : PREVIEW_TEACHER_GRID;
    } else {
      const ov = userId ? getProfileOverride(userId) : null;
      const dept = ov?.department ?? "AIML";
      const sem = ov?.semester ?? "Sem 3";
      const year = ov?.batchYear ?? "2026";
      const raw = window.localStorage.getItem(
        `sc_preview_timetable_class_${dept}__${sem}__${year}`,
      );
      grid = raw ? (JSON.parse(raw) as Record<string, GridCell>) : PREVIEW_STUDENT_GRID;
    }
  } catch {
    grid = role === "teacher" ? PREVIEW_TEACHER_GRID : PREVIEW_STUDENT_GRID;
  }
  const fakeEntries = Object.entries(grid).map(([k, cell]) => {
    const [day = "Monday", timeSlot = "09:00-10:00"] = k.split("|");
    return {
      day,
      timeSlot,
      subject: cell.subject,
      teacher: cell.teacher,
      ...(cell.room ? { room: cell.room } : {}),
    };
  });
  return resolveRealCurrentAndNext({
    role,
    timetable: {
      studentSchedulePlan: fakeEntries.map((e) => ({
        day: e.day,
        timeSlot: e.timeSlot,
        subject: e.subject,
        classLabel: e.teacher,
        classId: "preview-class",
        kind: "lecture",
        batch: null,
        generated: false,
        room: e.room ?? null,
      })),
    },
  });
}

function resolveHeroRole(role: UserRole): HeroRoleKey {
  if (role === "admin" || role === "teacher" || role === "cr") {
    return role;
  }
  return "student";
}

export function RoleHeroBanner({
  role,
  userName,
  userId,
}: {
  readonly role: UserRole;
  readonly userName?: string;
  readonly userId?: string;
}) {
  const heroKey = resolveHeroRole(role);
  const config = ROLE_HERO_CONFIG[heroKey];
  const cleanName = userName?.trim();
  const showClassCard = role === "student" || role === "cr" || role === "teacher";

  const [scheduleState, setScheduleState] = useState<RealScheduleResolution>({
    current: null,
    next: null,
    upcoming: [],
    totalSlots: 0,
  });
  const [slotReady, setSlotReady] = useState(!showClassCard);

  useEffect(() => {
    if (!showClassCard) return;
    let active = true;

    async function loadLiveClass() {
      if (userId && !userId.startsWith("preview-")) {
        const [ttRes, clsRes, nowRes] = await Promise.all([
          fetchTimetable(),
          fetchClasses(),
          fetchCurrentAndNextClass(),
        ]);
        if (!active) return;
        const resolved = resolveRealCurrentAndNext({
          role,
          timetable: ttRes.ok ? ttRes.data : null,
          classes: clsRes.ok ? clsRes.data.classes : [],
          nowPayload: nowRes.ok ? nowRes.data : null,
          now: new Date(),
        });
        setScheduleState(resolved);
        setSlotReady(true);
        return;
      }

      if (!active) return;
      setScheduleState(resolvePreviewResolution(role, userId));
      setSlotReady(true);
    }

    void loadLiveClass();
    const timer = window.setInterval(() => {
      void loadLiveClass();
    }, 30_000);
    const onWorkspaceRefresh = () => {
      void loadLiveClass();
    };
    window.addEventListener("sc-workspace-refresh", onWorkspaceRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("sc-workspace-refresh", onWorkspaceRefresh);
    };
  }, [role, userId, showClassCard]);

  const { current, next, upcoming } = scheduleState;
  const primarySlot = current ?? next;
  const followUpSlots = current ? upcoming.slice(0, 3) : upcoming.slice(1, 3);
  const primaryTint = primarySlot ? getSubjectTint(primarySlot.subject) : null;

  return (
    <section className="sc-role-hero sc-enter">
      <div className="sc-role-hero__content">
        <h1 className="sc-role-hero__title">Welcome back, {cleanName || config.roleTitle}</h1>
        <p
          className="sc-role-hero__quote"
          style={{
            marginTop: "1.2rem",
            marginBottom: "0.75rem",
            fontSize: "0.94rem",
            fontWeight: 400,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            opacity: 0.84,
            lineHeight: 1.7,
            maxWidth: "40rem",
            marginLeft: "auto",
            marginRight: "auto",
          }}
        >
          THE BEST WAY TO PREDICT THE FUTURE IS TO INVENT IT
        </p>

        {showClassCard && slotReady ? (
          <div
            className="sc-role-hero__note-card"
            aria-label="Real schedule next status"
            style={{
              width: "100%",
              maxWidth: "590px",
              padding: "0.95rem 1.15rem",
              textAlign: "left",
              marginTop: "0.4rem",
              background: "rgba(11, 18, 28, 0.90)",
              ...(primaryTint ? { borderLeft: `4px solid ${primaryTint.border}` } : {}),
            }}
          >
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.65rem",
                flexWrap: "wrap",
              }}
            >
              <div className="row" style={{ alignItems: "center", gap: "0.5rem" }}>
                <span
                  className={`badge ${current ? "badge--ok" : next ? "badge--ok" : "badge--pending"}`}
                  style={{ fontSize: "0.72rem", letterSpacing: "0.03em" }}
                >
                  {current ? "● LIVE CLASS NOW" : next ? "UP NEXT IN SCHEDULE" : "SCHEDULE"}
                </span>
                <span style={{ fontSize: "0.82rem", fontWeight: 600, opacity: 0.88 }}>
                  {current
                    ? `${current.timeLabel}${current.minutesRemaining ? ` · ${current.minutesRemaining}m left` : ""}`
                    : next
                      ? `${next.dayShort} · ${next.timeLabel}${
                          next.startsInMinutes
                            ? ` (${formatCountdownLabel(next.startsInMinutes)})`
                            : ""
                        }`
                      : "Today"}
                </span>
              </div>
              <div className="row" style={{ gap: "10px", alignItems: "center" }}>
                {primarySlot?.classId && (
                  <Link
                    href={`/classes?classId=${encodeURIComponent(primarySlot.classId)}`}
                    className="sc-text-btn"
                    style={{ fontSize: "0.8rem" }}
                  >
                    Enter Classroom →
                  </Link>
                )}
                <Link href="/schedule" className="sc-text-btn" style={{ fontSize: "0.82rem" }}>
                  Schedule →
                </Link>
              </div>
            </div>

            {primarySlot ? (
              <div className="stack" style={{ gap: "0.35rem", marginTop: "0.35rem" }}>
                <div
                  className="row"
                  style={{ justifyContent: "space-between", alignItems: "baseline", gap: "0.5rem" }}
                >
                  <strong style={{ fontSize: "1.02rem" }}>{primarySlot.subject}</strong>
                  {primarySlot.room && (
                    <span className="badge" style={{ fontSize: "0.7rem" }}>
                      {primarySlot.room}
                    </span>
                  )}
                </div>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {primarySlot.detail}
                </div>

                {current?.progressPercent !== undefined && (
                  <div
                    aria-label={`Lecture progress ${current.progressPercent}%`}
                    style={{
                      height: "5px",
                      borderRadius: "999px",
                      background: "var(--border)",
                      overflow: "hidden",
                      marginTop: "2px",
                    }}
                  >
                    <div
                      style={{
                        width: `${current.progressPercent}%`,
                        height: "100%",
                        background: primaryTint?.border ?? "#14b8a6",
                        borderRadius: "999px",
                        transition: "width 0.4s ease",
                      }}
                    />
                  </div>
                )}

                {followUpSlots.length > 0 && (
                  <div
                    className="stack"
                    style={{
                      gap: "0.3rem",
                      marginTop: "0.4rem",
                      paddingTop: "0.45rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <span
                      className="muted"
                      style={{
                        fontSize: "0.7rem",
                        fontWeight: 700,
                        textTransform: "uppercase",
                        letterSpacing: "0.06em",
                      }}
                    >
                      {current ? "Schedule Next" : "Coming Up Later"}
                    </span>
                    {followUpSlots.map((slot) => (
                      <div
                        key={slot.id}
                        className="row"
                        style={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.5rem",
                          fontSize: "0.8rem",
                        }}
                      >
                        <span style={{ fontWeight: 500, minWidth: 0 }}>
                          {slot.subject}
                          {slot.room ? ` · ${slot.room}` : ""}
                        </span>
                        <span
                          className="muted"
                          style={{ whiteSpace: "nowrap", fontSize: "0.76rem" }}
                        >
                          {slot.dayShort} · {slot.timeLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="muted" style={{ fontSize: "0.84rem", marginTop: "0.3rem" }}>
                No classes in your schedule yet. Open{" "}
                <Link href="/schedule" className="sc-text-btn" style={{ fontSize: "0.84rem" }}>
                  Schedule
                </Link>{" "}
                to Auto Arrange or add periods from your classes.
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
