import type { ClassTimetableTimingRow } from "@smartcampus/contracts";
import type { ParsedClassTimetableEntry } from "../routes/classes/shared.js";

const BREAK_SLOT_RE =
  /(\d{1,2})[:.](\d{2})\s*(AM|PM)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)?/gi;

const NON_SUBJECT_VALUES = new Set(["break", "tea break", "lunch break", "short break", "recess"]);

function normToken(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function buildAcronym(name: string): string {
  const words = name
    .split(/[^a-zA-Z0-9]+/)
    .map((w) => w.trim())
    .filter(
      (w) =>
        w.length > 0 && !["and", "of", "the", "with", "in", "for", "to"].includes(w.toLowerCase()),
    );
  if (words.length < 2) return "";
  return words.map((w) => w[0]!.toLowerCase()).join("");
}

/**
 * Extracts distinct display subjects from a class's timetable entries JSON.
 */
export function extractScheduleSubjectsFromEntries(rawJson: unknown): string[] {
  if (!Array.isArray(rawJson)) return [];
  const seen = new Map<string, string>();
  for (const item of rawJson) {
    if (!item || typeof item !== "object") continue;
    const rawSubj = String((item as { subject?: unknown }).subject ?? "").trim();
    if (!rawSubj) continue;
    // Handle batch-split cells like "DSA(B1) / AEC(B2)"
    const parts = rawSubj.includes("/") ? rawSubj.split("/") : [rawSubj];
    for (const part of parts) {
      const cleaned = part
        .replace(/\((?:B\d+|Batch\s*\d+|Lab|Tutorial)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!cleaned) continue;
      const key = normToken(cleaned);
      if (!key || NON_SUBJECT_VALUES.has(cleaned.toLowerCase())) continue;
      if (!seen.has(key)) {
        seen.set(key, cleaned);
      }
    }
  }
  return [...seen.values()];
}

/**
 * Matches manually saved teacher subjects against a class's actual schedule subjects
 * using normalized tokens, substring overlap, word overlap, and initialisms.
 */
export function matchManualSubjectsToSchedule(
  manualSubjects: readonly string[],
  scheduleSubjects: readonly string[],
): string[] {
  if (manualSubjects.length === 0 || scheduleSubjects.length === 0) return [];
  const matched = new Map<string, string>();

  for (const rawManual of manualSubjects) {
    const manual = rawManual.trim();
    const mNorm = normToken(manual);
    if (!mNorm) continue;
    const mWords = manual
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2);
    const mAcronym = buildAcronym(manual);

    let bestScore = 0;
    let bestTarget: string | null = null;

    for (const candidate of scheduleSubjects) {
      const cNorm = normToken(candidate);
      if (!cNorm) continue;
      const cAcronym = buildAcronym(candidate);
      const cWords = candidate
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 2);

      let score = 0;
      if (mNorm === cNorm) {
        score = 100;
      } else if (mAcronym && mAcronym === cNorm) {
        score = 90;
      } else if (cAcronym && cAcronym === mNorm) {
        score = 90;
      } else if (mAcronym.length >= 2 && cNorm.startsWith(mAcronym)) {
        score = 82;
      } else if (cAcronym.length >= 2 && mNorm.startsWith(cAcronym)) {
        score = 82;
      } else if (
        mNorm.length >= 2 &&
        cNorm.length >= 2 &&
        (cNorm.includes(mNorm) || mNorm.includes(cNorm))
      ) {
        score = 75;
      } else if (mWords.length > 0 && cWords.length > 0) {
        const overlap = mWords.filter((mw) =>
          cWords.some(
            (cw) =>
              cw === mw ||
              (mw.length >= 3 && cw.startsWith(mw)) ||
              (cw.length >= 3 && mw.startsWith(cw)),
          ),
        );
        if (overlap.length > 0) {
          score = 50 + Math.round((overlap.length / Math.max(mWords.length, cWords.length)) * 30);
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestTarget = candidate;
      }
    }

    if (bestTarget && bestScore >= 50) {
      matched.set(normToken(bestTarget), bestTarget);
    }
  }

  return [...matched.values()];
}

function parseMinutesPair(slot: string): [number, number] | null {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(slot.trim());
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return end > start ? [start, end] : null;
}

function to24h(hourRaw: number, minRaw: number, medRaw?: string): number {
  let hour = hourRaw;
  const med = medRaw?.toLowerCase();
  if (med === "pm" && hour < 12) hour += 12;
  else if (med === "am" && hour === 12) hour = 0;
  else if (!med && hour >= 1 && hour <= 6) hour += 12;
  return hour * 60 + minRaw;
}

function fmtMins(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Extracts atomic sorted period and break timing rows from uploaded schedule entries and text.
 */
export function deriveTimingsFromSchedule(
  entries: readonly ParsedClassTimetableEntry[],
  rawText?: string,
): ClassTimetableTimingRow[] {
  const slotMap = new Map<string, { start: number; end: number; isBreak: boolean }>();

  // 1. Scan raw OCR/document text for break columns & header time headers
  if (rawText) {
    const lines = rawText.split(/\r?\n/);
    for (const line of lines) {
      const hasBreakHint = /\b(tea|lunch|short|snack)?\s*break\b|\brecess\b/i.test(line);
      BREAK_SLOT_RE.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = BREAK_SLOT_RE.exec(line)) !== null) {
        const start = to24h(Number(match[1]), Number(match[2]), match[3]);
        let end = to24h(Number(match[4]), Number(match[5]), match[6]);
        if (!match[3] && !match[6] && end <= start && end < 12 * 60) {
          end += 12 * 60;
        }
        if (end <= start) continue;
        const id = `${fmtMins(start)}-${fmtMins(end)}`;
        const dur = end - start;
        const looksLikeBreak =
          (hasBreakHint && dur <= 50) ||
          (dur <= 25 && start >= 10 * 60 && end <= 14 * 60 + 30) ||
          (dur <= 45 && start >= 12 * 60 + 45 && end <= 14 * 60 + 15);
        const existing = slotMap.get(id);
        slotMap.set(id, {
          start,
          end,
          isBreak: Boolean(existing?.isBreak || looksLikeBreak),
        });
      }
    }
  }

  // 2. Collect distinct period slots from entries, preferring non-merged atomic columns
  const entryRanges: Array<{ id: string; start: number; end: number }> = [];
  for (const e of entries) {
    const pair = parseMinutesPair(e.timeSlot);
    if (!pair) continue;
    const id = `${fmtMins(pair[0])}-${fmtMins(pair[1])}`;
    if (!entryRanges.some((r) => r.id === id)) {
      entryRanges.push({ id, start: pair[0], end: pair[1] });
    }
  }

  for (const range of entryRanges) {
    // Skip adding merged spans when smaller atomic slots already cover both endpoints inside slotMap/entryRanges
    const coveredBySmaller = [...slotMap.values(), ...entryRanges].some(
      (inner) =>
        !(inner.start === range.start && inner.end === range.end) &&
        inner.start >= range.start &&
        inner.end <= range.end &&
        inner.end - inner.start < range.end - range.start,
    );
    if (coveredBySmaller) continue;
    if (!slotMap.has(range.id)) {
      slotMap.set(range.id, { start: range.start, end: range.end, isBreak: false });
    }
  }

  const ordered = [...slotMap.entries()]
    .map(([id, meta]) => ({ id, ...meta }))
    .sort((a, b) => a.start - b.start || a.end - b.end);

  // Drop wide header artifact spans if multiple non-overlapping atomic slots start & end inside them
  const finalRows: ClassTimetableTimingRow[] = [];
  for (const row of ordered) {
    const subRows = ordered.filter(
      (other) =>
        other.id !== row.id &&
        other.start >= row.start &&
        other.end <= row.end &&
        other.end - other.start < row.end - row.start,
    );
    if (subRows.length >= 2) {
      continue;
    }
    finalRows.push(row.isBreak ? { id: row.id, isBreak: true } : { id: row.id });
  }
  return finalRows;
}

/**
 * Auto-matches any class teacher's previously manually saved subjects onto newly published
 * class schedule subjects when that class previously had no per-class selection.
 */
export async function syncClassTeacherSubjectsOnScheduleUpdate(
  prisma: {
    classRoom: {
      findUnique: (args: {
        where: { id: string };
        select: { teacherId: true; teachers: { select: { teacherId: true } } };
      }) => Promise<{ teacherId: string | null; teachers: Array<{ teacherId: string }> } | null>;
    };
    user: {
      findMany: (args: {
        where: { id: { in: string[] } };
        select: { id: true; teachingSubjects: true; teachingClassSubjects: true };
      }) => Promise<
        Array<{ id: string; teachingSubjects: string[]; teachingClassSubjects: unknown }>
      >;
      update: (args: {
        where: { id: string };
        data: { teachingSubjects?: string[]; teachingClassSubjects: object };
      }) => Promise<unknown>;
    };
  },
  classId: string,
  timetableJson: unknown,
): Promise<void> {
  const scheduleSubjects = extractScheduleSubjectsFromEntries(timetableJson);
  if (scheduleSubjects.length === 0) return;

  const cls = await prisma.classRoom.findUnique({
    where: { id: classId },
    select: { teacherId: true, teachers: { select: { teacherId: true } } },
  });
  if (!cls) return;

  const teacherIds = [
    ...new Set(
      [cls.teacherId, ...cls.teachers.map((t) => t.teacherId)].filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      ),
    ),
  ];
  if (teacherIds.length === 0) return;

  const teachers = await prisma.user.findMany({
    where: { id: { in: teacherIds } },
    select: { id: true, teachingSubjects: true, teachingClassSubjects: true },
  });

  for (const teacher of teachers) {
    if (teacher.teachingSubjects.length === 0) continue;
    const rawMap =
      teacher.teachingClassSubjects &&
      typeof teacher.teachingClassSubjects === "object" &&
      !Array.isArray(teacher.teachingClassSubjects)
        ? (teacher.teachingClassSubjects as Record<string, unknown>)
        : {};
    const existingForClass = rawMap[classId];
    if (Array.isArray(existingForClass) && existingForClass.length > 0) continue;

    const matched = matchManualSubjectsToSchedule(teacher.teachingSubjects, scheduleSubjects);
    if (matched.length === 0) continue;

    const nextMap: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(rawMap)) {
      if (Array.isArray(v)) {
        nextMap[k] = v.filter((item): item is string => typeof item === "string");
      }
    }
    nextMap[classId] = matched;

    const unionSet = new Map<string, string>();
    for (const list of Object.values(nextMap)) {
      for (const s of list) {
        const key = s.toLowerCase();
        if (!unionSet.has(key)) unionSet.set(key, s);
      }
    }
    for (const prevSubj of teacher.teachingSubjects) {
      const k = prevSubj.toLowerCase();
      const wasReplacedByMatch = matched.some(
        (m) => matchManualSubjectsToSchedule([prevSubj], [m]).length > 0,
      );
      if (!wasReplacedByMatch && !unionSet.has(k)) {
        unionSet.set(k, prevSubj);
      }
    }

    await prisma.user.update({
      where: { id: teacher.id },
      data: {
        teachingClassSubjects: nextMap as unknown as object,
        teachingSubjects: [...unionSet.values()],
      },
    });
  }
}
