"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { TimetableCellDto, UserRole } from "@smartcampus/contracts";
import { fetchCurrentAndNextClass, getProfileOverride } from "../lib/api";

type HeroRoleKey = "admin" | "teacher" | "cr" | "student";

interface HeroConfig {
  readonly roleTitle: string;
  readonly tagline: string;
}

const ROLE_HERO_CONFIG: Record<HeroRoleKey, HeroConfig> = {
  admin: {
    roleTitle: "Admin",
    tagline: "Manage campus users, AI providers, and platform operations in one place.",
  },
  teacher: {
    roleTitle: "Teacher",
    tagline: "Create classes, appoint a Class CR, and manage notes, events, and assignments.",
  },
  cr: {
    roleTitle: "CR",
    tagline: "Represent your class with notes, schedule, events, and assignment updates.",
  },
  student: {
    roleTitle: "Student",
    tagline: "Access your classes, notes, schedule, events, and assignments anytime.",
  },
};

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const DAY_NUMBER_NAMES: Record<number, string> = {
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
  7: "Sun",
};

interface CompactClassSlot {
  readonly subject: string;
  readonly timeLabel: string;
  readonly detail: string;
  readonly dayLabel?: string;
}

interface GridCell {
  readonly subject: string;
  readonly teacher: string;
  readonly room?: string;
}

const DEFAULT_STUDENT_GRID: Record<string, GridCell> = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "Prof. Ananya Rao",
  },
  "Monday|10:00-11:00": {
    subject: "Data Structures & Algorithms (CS302)",
    teacher: "Dr. Vikram Menon",
  },
  "Tuesday|09:00-10:00": {
    subject: "Linear Algebra & Stats (MA301)",
    teacher: "Prof. Meera Iyer",
  },
  "Wednesday|11:15-12:15": {
    subject: "Python for AI Lab (AI303)",
    teacher: "Prof. Karthik Nair",
  },
  "Thursday|12:15-13:15": {
    subject: "Database Systems (CS304)",
    teacher: "Prof. Meera Iyer",
  },
  "Saturday|09:00-10:00": {
    subject: "AIML Seminar & Mentoring",
    teacher: "Class CR / Mentor",
  },
};

const DEFAULT_TEACHER_GRID: Record<string, GridCell> = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "AIML · Sem 3",
  },
  "Tuesday|10:00-11:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "CSE · Sem 3",
  },
  "Wednesday|11:15-12:15": {
    subject: "Python for AI Lab (AI303)",
    teacher: "AIML · Sem 3",
  },
};

function parseSlotMinutes(slotRange: string): { start: number; end: number } | null {
  const m = slotRange.match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return { start, end };
}

function resolveGridCurrentAndNext(
  role: UserRole,
  userId?: string,
  now: Date = new Date(),
): { current: CompactClassSlot | null; next: CompactClassSlot | null } {
  if (typeof window === "undefined") return { current: null, next: null };

  let grid: Record<string, GridCell> | null = null;
  try {
    if (role === "teacher") {
      const raw = window.localStorage.getItem(
        `sc_preview_timetable_teacher_${userId || "default"}`,
      );
      grid = raw ? (JSON.parse(raw) as Record<string, GridCell>) : DEFAULT_TEACHER_GRID;
    } else {
      const ov = userId ? getProfileOverride(userId) : null;
      const dept = ov?.department ?? "AIML";
      const sem = ov?.semester ?? "Sem 3";
      const year = ov?.batchYear ?? "2026";
      const exactKey = `sc_preview_timetable_class_${dept}__${sem}__${year}`;
      const raw = window.localStorage.getItem(exactKey);
      if (raw) {
        grid = JSON.parse(raw) as Record<string, GridCell>;
      } else {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i);
          if (k?.startsWith("sc_preview_timetable_class_")) {
            const val = window.localStorage.getItem(k);
            if (val) {
              grid = JSON.parse(val) as Record<string, GridCell>;
              break;
            }
          }
        }
        if (!grid) grid = DEFAULT_STUDENT_GRID;
      }
    }
  } catch {
    grid = role === "teacher" ? DEFAULT_TEACHER_GRID : DEFAULT_STUDENT_GRID;
  }

  const todayIdx = now.getDay();
  const todayName = WEEKDAYS[todayIdx] ?? "Monday";
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const parsedSlots = Object.entries(grid)
    .map(([key, cell]) => {
      const [day = "", slotRange = ""] = key.split("|");
      const range = parseSlotMinutes(slotRange);
      if (!range || !cell?.subject?.trim()) return null;
      return { day, slotRange, ...range, cell };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const todaySlots = parsedSlots
    .filter((s) => s.day === todayName)
    .sort((a, b) => a.start - b.start);

  const live = todaySlots.find((s) => s.start <= nowMin && nowMin < s.end) ?? null;
  const nextToday = todaySlots.find((s) => s.start > nowMin) ?? null;

  let nextSlot = nextToday;
  if (!nextSlot && parsedSlots.length > 0) {
    for (let offset = 1; offset <= 7; offset += 1) {
      const dayName = WEEKDAYS[(todayIdx + offset) % 7];
      const candidates = parsedSlots
        .filter((s) => s.day === dayName)
        .sort((a, b) => a.start - b.start);
      if (candidates[0]) {
        nextSlot = candidates[0];
        break;
      }
    }
  }

  return {
    current: live
      ? {
          subject: live.cell.subject,
          timeLabel: live.slotRange.replace("-", " – "),
          detail: live.cell.teacher,
        }
      : null,
    next: nextSlot
      ? {
          subject: nextSlot.cell.subject,
          timeLabel: nextSlot.slotRange.replace("-", " – "),
          detail: nextSlot.cell.teacher,
          dayLabel: nextSlot.day === todayName ? "Today" : nextSlot.day.slice(0, 3),
        }
      : null,
  };
}

function formatBackendSlot(cell: TimetableCellDto, includeDay = false): CompactClassSlot {
  const s = new Date(cell.startsAt);
  const e = new Date(cell.endsAt);
  const hhmm = (d: Date) =>
    `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return {
    subject: `${cell.subject.name} (${cell.subject.code})`,
    timeLabel: `${hhmm(s)} – ${hhmm(e)}`,
    detail: cell.subject.code,
    ...(includeDay ? { dayLabel: DAY_NUMBER_NAMES[cell.dayOfWeek] ?? "" } : {}),
  };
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

  const [currentSlot, setCurrentSlot] = useState<CompactClassSlot | null>(null);
  const [nextSlot, setNextSlot] = useState<CompactClassSlot | null>(null);
  const [slotReady, setSlotReady] = useState(!showClassCard);

  useEffect(() => {
    if (!showClassCard) return;
    let active = true;

    async function loadLiveClass() {
      const localResolved = resolveGridCurrentAndNext(role, userId);
      if (userId && !userId.startsWith("preview-")) {
        const res = await fetchCurrentAndNextClass();
        if (!active) return;
        if (res.ok && (res.data.currentClass || res.data.nextClass)) {
          setCurrentSlot(res.data.currentClass ? formatBackendSlot(res.data.currentClass) : null);
          setNextSlot(res.data.nextClass ? formatBackendSlot(res.data.nextClass, true) : null);
          setSlotReady(true);
          return;
        }
      }
      if (!active) return;
      setCurrentSlot(localResolved.current);
      setNextSlot(localResolved.next);
      setSlotReady(true);
    }

    void loadLiveClass();
    const timer = window.setInterval(() => {
      void loadLiveClass();
    }, 60_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [role, userId, showClassCard]);

  return (
    <section className="sc-role-hero sc-enter">
      <div className="sc-role-hero__content">
        <h1 className="sc-role-hero__title">Welcome back, {cleanName || config.roleTitle}</h1>
        <p
          className="sc-role-hero__quote"
          style={{
            marginTop: "1.4rem",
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
            aria-label="Current class status"
            style={{
              width: "100%",
              maxWidth: "560px",
              padding: "0.85rem 1.1rem",
              textAlign: "left",
              marginTop: "0.4rem",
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
                  className={`badge ${currentSlot ? "badge--ok" : "badge--pending"}`}
                  style={{ fontSize: "0.72rem", letterSpacing: "0.03em" }}
                >
                  {currentSlot ? "● LIVE NOW" : nextSlot ? "UP NEXT" : "SCHEDULE"}
                </span>
                <span style={{ fontSize: "0.82rem", fontWeight: 600, opacity: 0.85 }}>
                  {currentSlot
                    ? currentSlot.timeLabel
                    : nextSlot
                      ? `${nextSlot.dayLabel ? `${nextSlot.dayLabel} · ` : ""}${nextSlot.timeLabel}`
                      : "Today"}
                </span>
              </div>
              <Link href="/schedule" className="sc-text-btn" style={{ fontSize: "0.82rem" }}>
                Schedule →
              </Link>
            </div>

            {currentSlot ? (
              <div className="stack" style={{ gap: "0.2rem" }}>
                <strong style={{ fontSize: "0.98rem" }}>{currentSlot.subject}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {currentSlot.detail}
                  {nextSlot ? ` · Up next: ${nextSlot.subject} (${nextSlot.timeLabel})` : ""}
                </div>
              </div>
            ) : nextSlot ? (
              <div className="stack" style={{ gap: "0.2rem" }}>
                <strong style={{ fontSize: "0.98rem" }}>{nextSlot.subject}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {nextSlot.detail}
                </div>
              </div>
            ) : (
              <div className="muted" style={{ fontSize: "0.85rem" }}>
                No class scheduled right now. Open Schedule to review weekly slots.
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
