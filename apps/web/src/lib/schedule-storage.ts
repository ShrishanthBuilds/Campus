import type { ClassRoomDto, TimetableCellDto } from "@smartcampus/contracts";
import {
  buildPeriodRowsForEntries,
  DEFAULT_PERIOD_SLOTS,
  normalizeScheduleDay,
  normalizeScheduleTimeSlot,
  SCHEDULE_DAYS,
} from "./schedule-grid";

export const DAYS = SCHEDULE_DAYS;
export const DEPARTMENTS = ["AIML", "DSA", "CSE", "ECE", "EEE", "MECH", "CIVIL"] as const;
export const SEMESTERS = Array.from({ length: 12 }, (_, idx) => `Sem ${idx + 1}`);
export const YEARS = ["2024", "2025", "2026", "2027", "2028"] as const;
export const PERIOD_SLOTS = DEFAULT_PERIOD_SLOTS;

export interface GridCell {
  readonly subject: string;
  readonly teacher: string;
  readonly room?: string;
}

export type GridMap = Record<string, GridCell>;

export const STORAGE_PREFIX = "sc_preview_timetable_class_";
export const TEACHER_STORAGE_PREFIX = "sc_preview_timetable_teacher_";
export const MATCHED_CLASSES_PREFIX = "sc_teacher_matched_classes_";

const DEFAULT_AIML_SEM3_GRID: GridMap = {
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
  "Wednesday|11:15-12:15": {
    subject: "Python for AI Lab (AI303)",
    teacher: "Prof. Karthik Nair",
    room: "AI Lab 1",
  },
  "Thursday|12:15-13:15": {
    subject: "Database Systems (CS304)",
    teacher: "Prof. Meera Iyer",
    room: "AIML 301",
  },
  "Saturday|09:00-10:00": {
    subject: "AIML Seminar & Mentoring",
    teacher: "Class CR / Mentor",
    room: "Seminar Hall",
  },
};

export const DEFAULT_TEACHER_GRID: GridMap = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "AIML · Sem 3 (2026)",
    room: "AIML 301",
  },
  "Tuesday|10:00-11:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "CSE · Sem 3 (2026)",
    room: "CSE 202",
  },
  "Wednesday|11:15-12:15": {
    subject: "Deep Learning Lab (AI503)",
    teacher: "AIML · Sem 5 (2025)",
    room: "AI Lab 1",
  },
  "Thursday|09:00-10:00": {
    subject: "Neural Networks Tutorial",
    teacher: "AIML · Sem 3 (2026)",
    room: "Room 304",
  },
  "Friday|14:00-15:00": {
    subject: "Project Mentoring & Research",
    teacher: "Final Year Batch",
    room: "Faculty Cabin 2",
  },
};

export function loadClassGrid(dept: string, sem: string, year: string): GridMap {
  if (typeof window === "undefined") return {};
  const key = `${STORAGE_PREFIX}${dept}__${sem}__${year}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as GridMap;
    if (dept === "AIML" && sem === "Sem 3" && year === "2026") {
      window.localStorage.setItem(key, JSON.stringify(DEFAULT_AIML_SEM3_GRID));
      return DEFAULT_AIML_SEM3_GRID;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

export function saveClassGrid(dept: string, sem: string, year: string, grid: GridMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${dept}__${sem}__${year}`, JSON.stringify(grid));
  } catch {
    // Ignore storage errors
  }
}

export function loadTeacherGrid(userId: string): GridMap {
  if (typeof window === "undefined") return {};
  const key = `${TEACHER_STORAGE_PREFIX}${userId}`;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as GridMap;
    window.localStorage.setItem(key, JSON.stringify(DEFAULT_TEACHER_GRID));
    return DEFAULT_TEACHER_GRID;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_TEACHER_GRID;
}

export function saveTeacherGrid(userId: string, grid: GridMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${TEACHER_STORAGE_PREFIX}${userId}`, JSON.stringify(grid));
  } catch {
    // Ignore storage errors
  }
}

export function gridToClassEntries(grid: GridMap) {
  return Object.entries(grid).map(([slotKey, cell]) => {
    const [day = "Monday", timeSlot = "09:00-10:00"] = slotKey.split("|");
    return {
      day,
      timeSlot,
      subject: cell.subject,
      room: cell.room ?? null,
      teacherName: cell.teacher || null,
    };
  });
}

export function classEntriesToGrid(entries: ClassRoomDto["timetableEntries"]): GridMap {
  const next: GridMap = {};
  for (const slot of entries) {
    const day = normalizeScheduleDay(slot.day);
    const timeSlot = normalizeScheduleTimeSlot(slot.timeSlot);
    next[`${day}|${timeSlot}`] = {
      subject: slot.subject,
      teacher: slot.teacherName ?? "Faculty",
      ...(slot.room ? { room: slot.room } : {}),
    };
  }
  return next;
}

export function formatUtcHHMM(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

export function buildTeacherGridFromSchedule(
  entries: readonly TimetableCellDto[],
  matchedClasses: readonly { readonly sectionId: string; readonly className: string }[],
): GridMap {
  const classNameBySection = new Map<string, string>();
  for (const mc of matchedClasses) classNameBySection.set(mc.sectionId, mc.className);
  const next: GridMap = {};
  for (const cell of entries) {
    const dayName = DAYS[cell.dayOfWeek - 1];
    if (!dayName) continue;
    const slotId = `${formatUtcHHMM(cell.startsAt)}-${formatUtcHHMM(cell.endsAt)}`;
    next[`${dayName}|${slotId}`] = {
      subject: `${cell.subject.name} (${cell.subject.code})`,
      teacher: classNameBySection.get(cell.sectionId) ?? "Class",
    };
  }
  return next;
}

export function orderKeysRowByRow(targetGrid: GridMap): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  const rows = buildPeriodRowsForEntries(
    Object.keys(targetGrid).map((k) => ({ timeSlot: k.split("|")[1] ?? "" })),
  );
  for (const slot of rows) {
    if (slot.isBreak) continue;
    for (const day of DAYS) {
      const key = `${day}|${slot.id}`;
      if (targetGrid[key]) {
        ordered.push(key);
        seen.add(key);
      }
    }
  }
  for (const key of Object.keys(targetGrid)) {
    if (!seen.has(key)) ordered.push(key);
  }
  return ordered;
}
