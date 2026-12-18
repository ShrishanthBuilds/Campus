import type {
  ClassRoomDto,
  CurrentAndNextClassPayload,
  MatchedClassTimetableDto,
  TimetableCellDto,
  UserRole,
} from "@smartcampus/contracts";
import type { StudentArrangedSlotDto } from "./api";
import {
  normalizeScheduleDay,
  normalizeScheduleTimeSlot,
  parseSlotRangeMinutes,
  SCHEDULE_DAYS,
} from "./schedule-grid";

export interface RealScheduleSlot {
  readonly id: string;
  readonly day: string;
  readonly dayShort: string;
  readonly timeSlot: string;
  readonly timeLabel: string;
  readonly startMin: number;
  readonly endMin: number;
  readonly subject: string;
  readonly detail: string;
  readonly classId?: string;
  readonly className?: string;
  readonly room?: string;
  readonly isToday: boolean;
  readonly startsInMinutes?: number;
  readonly minutesRemaining?: number;
  readonly progressPercent?: number;
}

export interface RealScheduleResolution {
  readonly current: RealScheduleSlot | null;
  readonly next: RealScheduleSlot | null;
  readonly upcoming: readonly RealScheduleSlot[];
  readonly totalSlots: number;
}

const JS_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const DAY_NUMBER_TO_NAME: Record<number, string> = {
  1: "Monday",
  2: "Tuesday",
  3: "Wednesday",
  4: "Thursday",
  5: "Friday",
  6: "Saturday",
  7: "Sunday",
};

function isBreakLabel(subject: string): boolean {
  const clean = subject.trim();
  return !clean || /^(?:tea|lunch|short|snack)?\s*break$/i.test(clean);
}

function formatUtcHHMM(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "09:00";
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

interface RawCandidateSlot {
  readonly day: string;
  readonly timeSlot: string;
  readonly subject: string;
  readonly detail: string;
  readonly classId?: string;
  readonly className?: string;
  readonly room?: string;
  readonly priority: number;
}

/**
 * Resolves the user's real current ("LIVE NOW") and upcoming ("UP NEXT") classes
 * from backend personal schedules, teacher assignments, joined class schedules,
 * and /timetable/now entries. Never fabricates demo entries for real accounts.
 */
export function resolveRealCurrentAndNext(input: {
  readonly role: UserRole;
  readonly timetable?: {
    readonly entries?: readonly TimetableCellDto[];
    readonly matchedClasses?: readonly MatchedClassTimetableDto[];
    readonly studentSchedulePlan?: readonly StudentArrangedSlotDto[];
  } | null;
  readonly classes?: readonly ClassRoomDto[];
  readonly nowPayload?: CurrentAndNextClassPayload | null;
  readonly now?: Date;
}): RealScheduleResolution {
  const now = input.now ?? new Date();
  const todayJsIdx = now.getDay();
  const todayName = JS_WEEKDAYS[todayJsIdx] ?? "Monday";
  const nowMin = now.getHours() * 60 + now.getMinutes();

  const raw: RawCandidateSlot[] = [];

  // 1. Committed student personal schedule (highest fidelity for students & CRs)
  const studentPlan = input.timetable?.studentSchedulePlan ?? [];
  if (input.role !== "teacher" && studentPlan.length > 0) {
    for (const s of studentPlan) {
      raw.push({
        day: s.day,
        timeSlot: s.timeSlot,
        subject: s.subject,
        detail: s.classLabel || "Personal Schedule",
        ...(s.classId ? { classId: s.classId } : {}),
        ...(s.classLabel ? { className: s.classLabel } : {}),
        ...(s.room ? { room: s.room } : {}),
        priority: 4,
      });
    }
  }

  // 2. Real backend TimetableCell rows (filtered by teacher assignments when teacher)
  const sectionClassName = new Map<string, string>();
  for (const mc of input.timetable?.matchedClasses ?? []) {
    sectionClassName.set(mc.sectionId, mc.className);
  }
  const backendCells = input.timetable?.entries ?? [];
  for (const cell of backendCells) {
    const day = DAY_NUMBER_TO_NAME[cell.dayOfWeek];
    if (!day) continue;
    const slot = `${formatUtcHHMM(cell.startsAt)}-${formatUtcHHMM(cell.endsAt)}`;
    const matchedLabel = sectionClassName.get(cell.sectionId);
    raw.push({
      day,
      timeSlot: slot,
      subject: cell.subject.code
        ? `${cell.subject.name} (${cell.subject.code})`
        : cell.subject.name,
      detail: matchedLabel ?? cell.subject.code ?? "Class Schedule",
      ...(matchedLabel ? { className: matchedLabel } : {}),
      priority: 3,
    });
  }

  // 3. Joined / managed ClassRoom timetableEntries (covers live CR/Teacher class schedules immediately)
  for (const cls of input.classes ?? []) {
    for (const entry of cls.timetableEntries ?? []) {
      const detailParts = [
        cls.name,
        entry.teacherName?.trim() || cls.teachers[0]?.displayName || "",
      ].filter(Boolean);
      raw.push({
        day: entry.day,
        timeSlot: entry.timeSlot,
        subject: entry.subject,
        detail: detailParts.join(" · "),
        classId: cls.id,
        className: cls.name,
        ...(entry.room ? { room: entry.room } : {}),
        priority: 2,
      });
    }
  }

  // 4. Fallback /timetable/now items if nothing else was loaded
  if (raw.length === 0 && input.nowPayload) {
    for (const cell of [input.nowPayload.currentClass, input.nowPayload.nextClass]) {
      if (!cell) continue;
      const day = DAY_NUMBER_TO_NAME[cell.dayOfWeek];
      if (!day) continue;
      raw.push({
        day,
        timeSlot: `${formatUtcHHMM(cell.startsAt)}-${formatUtcHHMM(cell.endsAt)}`,
        subject: cell.subject.code
          ? `${cell.subject.name} (${cell.subject.code})`
          : cell.subject.name,
        detail: cell.subject.code || "Class Schedule",
        priority: 1,
      });
    }
  }

  // Normalize and deduplicate slots by (day, timeSlot, subject) preserving highest priority
  const deduped = new Map<
    string,
    {
      day: string;
      timeSlot: string;
      startMin: number;
      endMin: number;
      subject: string;
      detail: string;
      classId?: string;
      className?: string;
      room?: string;
      priority: number;
    }
  >();

  for (const item of raw) {
    const day = normalizeScheduleDay(String(item.day ?? ""));
    const timeSlot = normalizeScheduleTimeSlot(String(item.timeSlot ?? ""));
    const subjectStr = String(item.subject ?? "").trim();
    const range = parseSlotRangeMinutes(timeSlot);
    if (!day || !range || isBreakLabel(subjectStr)) continue;
    const [startMin, endMin] = range;
    const normSubj = subjectStr.toLowerCase();
    const key = `${day}|${timeSlot}|${normSubj}`;
    const existing = deduped.get(key);
    if (!existing || item.priority > existing.priority) {
      deduped.set(key, {
        day,
        timeSlot,
        startMin,
        endMin,
        subject: subjectStr,
        detail: String(item.detail ?? "").trim() || "Class Schedule",
        ...(item.classId ? { classId: item.classId } : {}),
        ...(item.className ? { className: item.className } : {}),
        ...(item.room ? { room: item.room } : {}),
        priority: item.priority,
      });
    }
  }

  const allParsed = [...deduped.values()];
  if (allParsed.length === 0) {
    return { current: null, next: null, upcoming: [], totalSlots: 0 };
  }

  // Compute day offset relative to today (0 = today, 1..6 = upcoming days, 7 = next week same day)
  const orderedUpcoming: Array<RealScheduleSlot & { _sortKey: number }> = [];
  let currentSlot: RealScheduleSlot | null = null;

  for (const item of allParsed) {
    const itemJsDay = JS_WEEKDAYS.indexOf(item.day as (typeof JS_WEEKDAYS)[number]);
    const fallbackDay = SCHEDULE_DAYS.indexOf(item.day as (typeof SCHEDULE_DAYS)[number]) + 1;
    const resolvedJsDay = itemJsDay >= 0 ? itemJsDay : fallbackDay;
    const timeLabel = item.timeSlot.replace("-", " – ");

    if (item.day === todayName && item.startMin <= nowMin && nowMin < item.endMin) {
      const duration = Math.max(1, item.endMin - item.startMin);
      const elapsed = Math.max(0, nowMin - item.startMin);
      const minutesRemaining = Math.max(1, item.endMin - nowMin);
      const candidate: RealScheduleSlot = {
        id: `${item.day}|${item.timeSlot}|${item.subject}`,
        day: item.day,
        dayShort: "Today",
        timeSlot: item.timeSlot,
        timeLabel,
        startMin: item.startMin,
        endMin: item.endMin,
        subject: item.subject,
        detail: item.detail,
        ...(item.classId ? { classId: item.classId } : {}),
        ...(item.className ? { className: item.className } : {}),
        ...(item.room ? { room: item.room } : {}),
        isToday: true,
        minutesRemaining,
        progressPercent: Math.min(100, Math.max(4, Math.round((elapsed / duration) * 100))),
      };
      if (!currentSlot || item.startMin < currentSlot.startMin) {
        currentSlot = candidate;
      }
      continue;
    }

    let dayOffset = (resolvedJsDay - todayJsIdx + 7) % 7;
    if (dayOffset === 0 && item.startMin <= nowMin) {
      dayOffset = 7;
    }
    const minsUntil =
      dayOffset === 0 ? item.startMin - nowMin : dayOffset * 24 * 60 + item.startMin - nowMin;

    orderedUpcoming.push({
      id: `${item.day}|${item.timeSlot}|${item.subject}`,
      day: item.day,
      dayShort: dayOffset === 0 ? "Today" : dayOffset === 1 ? "Tomorrow" : item.day.slice(0, 3),
      timeSlot: item.timeSlot,
      timeLabel,
      startMin: item.startMin,
      endMin: item.endMin,
      subject: item.subject,
      detail: item.detail,
      ...(item.classId ? { classId: item.classId } : {}),
      ...(item.className ? { className: item.className } : {}),
      ...(item.room ? { room: item.room } : {}),
      isToday: dayOffset === 0,
      startsInMinutes: Math.max(1, minsUntil),
      _sortKey: dayOffset * 24 * 60 + item.startMin,
    });
  }

  orderedUpcoming.sort((a, b) => a._sortKey - b._sortKey);
  const cleanUpcoming: RealScheduleSlot[] = orderedUpcoming.map(
    ({ _sortKey: _ignored, ...rest }) => rest,
  );

  return {
    current: currentSlot,
    next: cleanUpcoming[0] ?? null,
    upcoming: cleanUpcoming.slice(0, 3),
    totalSlots: allParsed.length,
  };
}

export function formatCountdownLabel(minutes: number | undefined): string {
  if (typeof minutes !== "number" || !Number.isFinite(minutes) || minutes <= 0) return "";
  if (minutes < 60) return `in ${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hrs < 24) return rem > 0 ? `in ${hrs}h ${rem}m` : `in ${hrs}h`;
  const days = Math.floor(hrs / 24);
  return days === 1 ? "Tomorrow" : `in ${days}d`;
}
