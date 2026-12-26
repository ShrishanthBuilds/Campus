"use client";

import { ArrowRight, CalendarClock, Shield, Users } from "lucide-react";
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

  const { current, next } = scheduleState;
  const primarySlot = current ?? next;
  const primaryTint = primarySlot ? getSubjectTint(primarySlot.subject) : null;

  return (
    <section className="sc-role-hero sc-enter pb-24 sm:pb-28">
      <div className="sc-role-hero__content">
        <span className="badge badge--ok inline-flex items-center gap-1.5 px-3 py-1 text-[0.72rem] font-semibold tracking-[0.04em] uppercase">
          {config.roleTitle} Workspace
        </span>
        <h1 className="sc-role-hero__title tracking-[-0.025em]">
          Welcome back, {cleanName || config.roleTitle}
        </h1>
        <p className="sc-role-hero__quote mx-auto mb-1 mt-1 max-w-[40rem] text-[0.82rem] font-normal uppercase leading-[1.65] tracking-[0.16em] opacity-85 sm:text-[0.9rem]">
          THE BEST WAY TO PREDICT THE FUTURE IS TO INVENT IT
        </p>

        {showClassCard && slotReady ? (
          <div
            className="sc-role-hero__note-card sc-enter sc-enter--d1 mt-1 w-full max-w-[500px] gap-2 p-4 text-left transition-transform duration-200 hover:-translate-y-0.5"
            aria-label="Real schedule next status"
            style={primaryTint ? { borderLeft: `4px solid ${primaryTint.border}` } : undefined}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className={`badge ${current || next ? "badge--ok" : "badge--pending"} inline-flex shrink-0 items-center gap-1.5 px-2.5 py-0.5 text-[0.68rem] font-semibold tracking-[0.03em]`}
                >
                  {current ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 motion-safe:animate-pulse"
                      />
                      <span>LIVE</span>
                    </>
                  ) : next ? (
                    "UP NEXT"
                  ) : (
                    "SCHEDULE"
                  )}
                </span>
                <span className="truncate text-[0.79rem] font-semibold opacity-90">
                  {current
                    ? `${current.timeLabel}${current.minutesRemaining ? ` · ${current.minutesRemaining}m left` : ""}`
                    : next
                      ? `${next.dayShort} · ${next.timeLabel}${
                          next.startsInMinutes
                            ? ` (${formatCountdownLabel(next.startsInMinutes)})`
                            : ""
                        }`
                      : "No slots yet"}
                </span>
              </div>
              <Link
                href="/schedule"
                className="sc-text-btn inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.78rem] font-semibold transition-opacity hover:opacity-80"
                style={{ color: "var(--text)" }}
              >
                <span>Schedule</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>

            {primarySlot ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <strong className="min-w-0 truncate text-[0.95rem] font-semibold leading-snug">
                    {primarySlot.subject}
                  </strong>
                  {primarySlot.room && (
                    <span className="badge shrink-0 px-2 py-0.5 text-[0.66rem] font-semibold">
                      {primarySlot.room}
                    </span>
                  )}
                </div>
                <div className="muted truncate text-[0.79rem]">{primarySlot.detail}</div>
                {current?.progressPercent !== undefined && (
                  <div
                    aria-label={`Lecture progress ${current.progressPercent}%`}
                    className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--border)]"
                  >
                    <div
                      className="h-full rounded-full transition-[width] duration-300 ease-out"
                      style={{
                        width: `${current.progressPercent}%`,
                        background: primaryTint?.border ?? "var(--accent)",
                      }}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="muted text-[0.82rem] leading-relaxed">
                Your schedule is clear for now — open Schedule to auto arrange or add periods.
              </div>
            )}
          </div>
        ) : null}

        <div className="sc-enter sc-enter--d2 mt-2 flex flex-wrap items-center justify-center gap-2.5">
          {role === "admin" ? (
            <>
              <Link
                href="/admin/users"
                className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[0.9rem]"
              >
                <Shield className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Manage Users</span>
              </Link>
              <Link
                href="/admin/whatsapp"
                className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[0.9rem]"
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>WhatsApp Console</span>
              </Link>
            </>
          ) : (
            <>
              <Link
                href="/classes"
                className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[0.9rem]"
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Open Classes</span>
              </Link>
              <Link
                href="/schedule"
                className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[0.9rem]"
              >
                <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>View Schedule</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
