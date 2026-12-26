import { createHash } from "node:crypto";

export const SCHEDULE_WEEK_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type ScheduleSlotKind = "lecture" | "lab" | "tutorial" | "elective" | "activity" | "study";

export interface NormalizedScheduleSlot {
  readonly id: string;
  readonly classId: string;
  readonly className: string;
  readonly subject: string;
  readonly batch: string | null;
  readonly kind: ScheduleSlotKind;
  readonly day: string;
  readonly timeSlot: string;
  readonly startMin: number;
  readonly endMin: number;
  readonly room: string | null;
  readonly teacherName: string | null;
  readonly choiceGroup: string | null;
  readonly generated?: boolean;
}

export interface StudentClassPrefInput {
  readonly classId: string;
  readonly batch: string | null;
  readonly electiveIds: readonly string[];
}

export interface StudentTaskDeadlineInput {
  readonly id: string;
  readonly title: string;
  readonly subject: string | null;
  readonly kind: "exam" | "assignment";
  readonly dueAtIso: string;
}

export interface StudentAutoArrangeInput {
  readonly now?: Date;
  readonly classes: ReadonlyArray<{
    readonly classId: string;
    readonly className: string;
    readonly entries: ReadonlyArray<{
      readonly day: string;
      readonly timeSlot: string;
      readonly subject: string;
      readonly room: string | null;
      readonly teacherName: string | null;
    }>;
  }>;
  readonly classPrefs: readonly StudentClassPrefInput[];
  readonly includeStudyBlocks: boolean;
  readonly dailyStudyCapMins?: number;
  readonly tasks?: readonly StudentTaskDeadlineInput[];
  readonly currentEntries?: ReadonlyArray<{
    readonly day: string;
    readonly timeSlot: string;
    readonly subject: string;
    readonly classLabel?: string;
    readonly kind?: string;
  }>;
}

export interface BatchPromptOption {
  readonly classId: string;
  readonly className: string;
  readonly options: readonly string[];
}

export interface ConflictPair {
  readonly day: string;
  readonly a: NormalizedScheduleSlot;
  readonly b: NormalizedScheduleSlot;
}

export interface StudentArrangedSlotDto {
  readonly day: string;
  readonly timeSlot: string;
  readonly classId: string | null;
  readonly classLabel: string;
  readonly subject: string;
  readonly room: string | null;
  readonly kind: ScheduleSlotKind;
  readonly batch: string | null;
  readonly generated: boolean;
}

export interface StudentPlanDiffSummary {
  readonly added: number;
  readonly removed: number;
  readonly kept: number;
}

function parseMinutesRange(
  slot: string,
): { timeSlot: string; startMin: number; endMin: number } | null {
  const m =
    /(\d{1,2})[:.](\d{2})\s*(AM|PM)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)?/i.exec(
      slot,
    );
  const to24 = (hRaw: number, min: number, med?: string) => {
    let h = hRaw;
    const low = med?.toLowerCase();
    if (low === "pm" && h < 12) h += 12;
    else if (low === "am" && h === 12) h = 0;
    else if (!low && h >= 1 && h <= 6) h += 12;
    return h * 60 + min;
  };
  if (!m) return null;
  const h1 = Number(m[1]);
  const m1 = Number(m[2]);
  const h2 = Number(m[4]);
  const m2 = Number(m[5]);
  if (h1 < 0 || h1 > 23 || h2 < 0 || h2 > 23 || m1 < 0 || m1 > 59 || m2 < 0 || m2 > 59) {
    return null;
  }
  const s = to24(h1, m1, m[3]);
  let e = to24(h2, m2, m[6]);
  if (!m[3] && !m[6] && e <= s && e < 12 * 60) e += 12 * 60;
  if (e <= s || e > 24 * 60) return null;
  const fmt = (t: number) =>
    `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  return { timeSlot: `${fmt(s)}-${fmt(e)}`, startMin: s, endMin: e };
}

function normalizeDayName(raw: string): string | null {
  const low = raw.trim().toLowerCase();
  return SCHEDULE_WEEK_DAYS.find((d) => d.toLowerCase().startsWith(low.slice(0, 3))) ?? null;
}

function inferKind(subject: string): ScheduleSlotKind {
  const low = subject.toLowerCase();
  if (/\blab\b|\(b\d+\)/i.test(low)) return "lab";
  if (/\btutorial\b|\btut\b/.test(low)) return "tutorial";
  if (/\belective\b|\bopen\b|\baec\b/.test(low)) return "elective";
  if (/\bsports\b|\bclub\b|\bplacement\b|\blibrary\b|\bmentoring\b|\baicte\b/.test(low)) {
    return "activity";
  }
  return "lecture";
}

/**
 * Split combined batch cells like "DSA(B1) / AEC(B2)" into individual NormalizedScheduleSlots
 * sharing a `choiceGroup` so batch filtering or CSP resolution picks cleanly.
 */
export function expandClassEntriesToSlots(classes: StudentAutoArrangeInput["classes"]): {
  slots: NormalizedScheduleSlot[];
  batchesByClass: Map<string, { className: string; batches: Set<string> }>;
} {
  const slots: NormalizedScheduleSlot[] = [];
  const seenKeys = new Set<string>();
  const batchesByClass = new Map<string, { className: string; batches: Set<string> }>();

  for (const cls of classes) {
    let bucket = batchesByClass.get(cls.classId);
    if (!bucket) {
      bucket = { className: cls.className, batches: new Set<string>() };
      batchesByClass.set(cls.classId, bucket);
    }

    for (const raw of cls.entries) {
      const day = normalizeDayName(raw.day);
      const parsedTime = parseMinutesRange(raw.timeSlot);
      if (!day || !parsedTime) continue;

      const rawSubject = raw.subject.trim();
      if (!rawSubject) continue;

      // Detect slash-separated batch parts such as "DSA(B1) / AEC(B2)"
      const parts = rawSubject
        .split(/\s*\/\s*/)
        .map((p) => p.trim())
        .filter(Boolean);
      const batchMatches = parts.map((part) => {
        const bm = /\(([A-Z]\d+|\d+|Batch\s*[A-Z0-9]+)\)/i.exec(part);
        return bm ? bm[1]!.replace(/\s+/g, "").toUpperCase() : null;
      });
      const hasMultiBatchSplit =
        parts.length > 1 && batchMatches.every((b) => typeof b === "string" && b.length > 0);

      if (hasMultiBatchSplit) {
        const groupId = `${cls.classId}|${day}|${parsedTime.timeSlot}`;
        parts.forEach((part, idx) => {
          const batch = batchMatches[idx]!;
          const slotId = `${groupId}|${batch}`;
          if (seenKeys.has(slotId)) return;
          seenKeys.add(slotId);
          bucket!.batches.add(batch);
          slots.push({
            id: slotId,
            classId: cls.classId,
            className: cls.className,
            subject: part,
            batch,
            kind: inferKind(part),
            day,
            timeSlot: parsedTime.timeSlot,
            startMin: parsedTime.startMin,
            endMin: parsedTime.endMin,
            room: raw.room,
            teacherName: raw.teacherName,
            choiceGroup: groupId,
          });
        });
      } else {
        const singleBatchMatch = /\(([A-Z]\d+)\)/i.exec(rawSubject);
        const batch = singleBatchMatch ? singleBatchMatch[1]!.toUpperCase() : null;
        if (batch) bucket.batches.add(batch);
        const slotId = `${cls.classId}|${day}|${parsedTime.timeSlot}|${rawSubject.toLowerCase()}`;
        if (seenKeys.has(slotId)) continue;
        seenKeys.add(slotId);
        slots.push({
          id: `${cls.classId}|${day}|${parsedTime.timeSlot}|${rawSubject}`,
          classId: cls.classId,
          className: cls.className,
          subject: rawSubject,
          batch,
          kind: inferKind(rawSubject),
          day,
          timeSlot: parsedTime.timeSlot,
          startMin: parsedTime.startMin,
          endMin: parsedTime.endMin,
          room: raw.room,
          teacherName: raw.teacherName,
          choiceGroup: null,
        });
      }
    }
  }

  return { slots, batchesByClass };
}

/**
 * O(n log n) sweep-line overlap detector grouped by day of week.
 */
export function sweepLineConflicts(slots: readonly NormalizedScheduleSlot[]): ConflictPair[] {
  const conflicts: ConflictPair[] = [];
  for (const day of SCHEDULE_WEEK_DAYS) {
    const daySlots = slots
      .filter((s) => s.day === day)
      .sort(
        (a, b) =>
          a.startMin - b.startMin ||
          a.endMin - b.endMin ||
          a.subject.localeCompare(b.subject) ||
          a.id.localeCompare(b.id),
      );
    if (daySlots.length < 2) continue;

    const active: NormalizedScheduleSlot[] = [daySlots[0]!];
    for (let i = 1; i < daySlots.length; i += 1) {
      const cur = daySlots[i]!;
      let writeIdx = 0;
      for (let j = 0; j < active.length; j += 1) {
        const prev = active[j]!;
        if (prev.endMin > cur.startMin) {
          conflicts.push({ day, a: prev, b: cur });
          active[writeIdx++] = prev;
        }
      }
      active.length = writeIdx;
      active.push(cur);
    }
  }
  return conflicts;
}

function slotsOverlap(a: NormalizedScheduleSlot, b: NormalizedScheduleSlot): boolean {
  return a.day === b.day && a.startMin < b.endMin && b.startMin < a.endMin;
}

/**
 * MRV + Forward-Checking CSP solver for unresolved batch/choice groups.
 */
function solveChoiceGroupsCsp(
  fixedSlots: readonly NormalizedScheduleSlot[],
  choiceGroups: Map<string, NormalizedScheduleSlot[]>,
): { chosen: NormalizedScheduleSlot[]; unresolvedGroups: string[] } {
  const variables = [...choiceGroups.entries()]
    .map(([groupId, options]) => ({
      groupId,
      options: [...options].sort(
        (a, b) => a.classId.localeCompare(b.classId) || a.subject.localeCompare(b.subject),
      ),
    }))
    .sort((a, b) => a.groupId.localeCompare(b.groupId));

  if (variables.length === 0) return { chosen: [], unresolvedGroups: [] };

  // Prune options against fixedSlots upfront
  const domains = new Map<string, NormalizedScheduleSlot[]>();
  for (const v of variables) {
    domains.set(
      v.groupId,
      v.options.filter((opt) => !fixedSlots.some((fx) => slotsOverlap(fx, opt))),
    );
  }

  const assigned = new Map<string, NormalizedScheduleSlot>();
  const unresolvedGroups: string[] = [];
  const MAX_BACKTRACK_STEPS = 5000;
  let steps = 0;

  function backtrack(): boolean {
    steps += 1;
    if (steps > MAX_BACKTRACK_STEPS) return false;
    const unassigned = variables.filter((v) => !assigned.has(v.groupId));
    if (unassigned.length === 0) return true;

    // Minimum Remaining Values (MRV) heuristic
    unassigned.sort(
      (a, b) =>
        (domains.get(a.groupId)?.length ?? 0) - (domains.get(b.groupId)?.length ?? 0) ||
        a.groupId.localeCompare(b.groupId),
    );
    const nextVar = unassigned[0]!;
    const candidates = domains.get(nextVar.groupId) ?? [];
    if (candidates.length === 0) return false;

    for (const choice of candidates) {
      // Forward checking: ensure remaining unassigned variables stay non-empty
      const pruned = new Map<string, NormalizedScheduleSlot[]>();
      let deadEnd = false;
      for (const other of unassigned) {
        if (other.groupId === nextVar.groupId) continue;
        const curDom = domains.get(other.groupId) ?? [];
        const nextDom = curDom.filter((opt) => !slotsOverlap(choice, opt));
        if (nextDom.length === 0) {
          deadEnd = true;
          break;
        }
        pruned.set(other.groupId, nextDom);
      }
      if (deadEnd) continue;

      assigned.set(nextVar.groupId, choice);
      const saved = new Map<string, NormalizedScheduleSlot[]>();
      for (const [k, dom] of pruned.entries()) {
        saved.set(k, domains.get(k)!);
        domains.set(k, dom);
      }

      if (backtrack()) return true;

      assigned.delete(nextVar.groupId);
      for (const [k, oldDom] of saved.entries()) {
        domains.set(k, oldDom);
      }
    }
    return false;
  }

  if (!backtrack()) {
    // Fallback deterministic assignment for satisfiable subset; track failures cleanly
    const placed: NormalizedScheduleSlot[] = [...fixedSlots];
    for (const v of variables) {
      const valid = v.options.find((opt) => !placed.some((p) => slotsOverlap(p, opt)));
      if (valid) {
        assigned.set(v.groupId, valid);
        placed.push(valid);
      } else if (v.options[0]) {
        unresolvedGroups.push(
          `${v.options[0].day} ${v.options[0].timeSlot} (${v.options[0].className})`,
        );
      }
    }
  }

  return { chosen: [...assigned.values()], unresolvedGroups };
}

function weaveStudyBlocksForGaps(options: {
  readonly fixedSlots: readonly NormalizedScheduleSlot[];
  readonly tasks: readonly StudentTaskDeadlineInput[];
  readonly now: Date;
  readonly dailyCapMins: number;
}): NormalizedScheduleSlot[] {
  const { fixedSlots, tasks, now, dailyCapMins } = options;
  if (tasks.length === 0) return [];

  const sortedTasks = tasks
    .map((t) => {
      const dueMs = Date.parse(t.dueAtIso);
      const daysLeft = Number.isFinite(dueMs)
        ? Math.max(1, (dueMs - now.getTime()) / (24 * 60 * 60 * 1000))
        : 14;
      const wType = t.kind === "exam" ? 3.0 : 2.0;
      const urgency = wType / (daysLeft * daysLeft);
      return { task: t, urgency };
    })
    .sort((a, b) => b.urgency - a.urgency || a.task.id.localeCompare(b.task.id));

  const studySlots: NormalizedScheduleSlot[] = [];
  const STUDY_DAY_START = 9 * 60;
  const STUDY_DAY_END = 18 * 60 + 30;
  const BLOCK_MINS = 45;
  const BUFFER_MINS = 10;
  if (!Number.isFinite(dailyCapMins) || dailyCapMins < BLOCK_MINS) return [];
  let taskCursor = 0;

  for (const day of SCHEDULE_WEEK_DAYS) {
    const busy = fixedSlots
      .filter((s) => s.day === day)
      .map((s) => ({
        start: Math.max(STUDY_DAY_START, s.startMin - BUFFER_MINS),
        end: Math.min(STUDY_DAY_END, s.endMin + BUFFER_MINS),
      }))
      .sort((a, b) => a.start - b.start);

    // Build free intervals >= 45m
    const gaps: Array<{ start: number; end: number }> = [];
    let cursor = STUDY_DAY_START;
    for (const b of busy) {
      if (b.start - cursor >= BLOCK_MINS) {
        gaps.push({ start: cursor, end: b.start });
      }
      cursor = Math.max(cursor, b.end);
    }
    if (STUDY_DAY_END - cursor >= BLOCK_MINS) {
      gaps.push({ start: cursor, end: STUDY_DAY_END });
    }

    let placedDaily = 0;
    for (const gap of gaps) {
      if (placedDaily + BLOCK_MINS > dailyCapMins) break;
      const startMin = gap.start;
      const endMin = gap.start + BLOCK_MINS;
      const pick = sortedTasks[taskCursor % sortedTasks.length]!.task;
      taskCursor += 1;
      const fmt = (t: number) =>
        `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
      const timeSlot = `${fmt(startMin)}-${fmt(endMin)}`;
      studySlots.push({
        id: `study|${day}|${timeSlot}|${pick.id}`,
        classId: null as unknown as string,
        className: pick.kind === "exam" ? "Exam Prep" : "Study Focus",
        subject: `Study: ${pick.title}`,
        batch: null,
        kind: "study",
        day,
        timeSlot,
        startMin,
        endMin,
        room: null,
        teacherName: null,
        choiceGroup: null,
        generated: true,
      });
      placedDaily += BLOCK_MINS;
    }
  }

  return studySlots;
}

export function computeCanonicalPlanHash(entries: readonly StudentArrangedSlotDto[]): string {
  const normalized = [...entries]
    .map((e) => ({
      day: e.day,
      timeSlot: e.timeSlot,
      classLabel: e.classLabel,
      subject: e.subject,
      kind: e.kind,
      batch: e.batch,
    }))
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        a.timeSlot.localeCompare(b.timeSlot) ||
        a.subject.localeCompare(b.subject) ||
        a.classLabel.localeCompare(b.classLabel) ||
        a.kind.localeCompare(b.kind) ||
        (a.batch ?? "").localeCompare(b.batch ?? ""),
    );
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex");
}

export function arrangeStudentSchedule(input: StudentAutoArrangeInput): {
  readonly arranged: boolean;
  readonly needsInput: readonly BatchPromptOption[];
  readonly entries: readonly StudentArrangedSlotDto[];
  readonly hardConflicts: readonly string[];
  readonly diff: StudentPlanDiffSummary;
  readonly planHash: string;
  readonly matchedClasses: readonly string[];
  readonly summary: string;
} {
  const prefByClass = new Map(input.classPrefs.map((p) => [p.classId, p]));
  const { slots, batchesByClass } = expandClassEntriesToSlots(input.classes);

  const needsInput: BatchPromptOption[] = [];
  for (const [classId, info] of batchesByClass.entries()) {
    const pref = prefByClass.get(classId);
    if (info.batches.size > 1 && (!pref || !pref.batch)) {
      needsInput.push({
        classId,
        className: info.className,
        options: [...info.batches].sort(),
      });
    }
  }

  const fixedSlots: NormalizedScheduleSlot[] = [];
  const unresolvedChoiceGroups = new Map<string, NormalizedScheduleSlot[]>();

  for (const slot of slots) {
    const pref = prefByClass.get(slot.classId);
    if (slot.batch && pref?.batch) {
      if (slot.batch.toUpperCase() === pref.batch.toUpperCase()) {
        fixedSlots.push(slot);
      }
      continue;
    }
    if (slot.choiceGroup) {
      const list = unresolvedChoiceGroups.get(slot.choiceGroup) ?? [];
      list.push(slot);
      unresolvedChoiceGroups.set(slot.choiceGroup, list);
      continue;
    }
    fixedSlots.push(slot);
  }

  const cspResult = solveChoiceGroupsCsp(fixedSlots, unresolvedChoiceGroups);
  const academicSlots = [...fixedSlots, ...cspResult.chosen];

  // Sweep-line conflict detection on combined classes; keep earliest deterministic slot and surface irreducible conflicts
  const daySorted = [...academicSlots].sort(
    (a, b) =>
      SCHEDULE_WEEK_DAYS.indexOf(a.day as (typeof SCHEDULE_WEEK_DAYS)[number]) -
        SCHEDULE_WEEK_DAYS.indexOf(b.day as (typeof SCHEDULE_WEEK_DAYS)[number]) ||
      a.startMin - b.startMin ||
      a.endMin - b.endMin ||
      a.classId.localeCompare(b.classId) ||
      a.subject.localeCompare(b.subject) ||
      a.id.localeCompare(b.id),
  );
  const acceptedAcademic: NormalizedScheduleSlot[] = [];
  const hardConflicts: string[] = [...cspResult.unresolvedGroups];
  for (const candidate of daySorted) {
    const clash = acceptedAcademic.find((existing) => slotsOverlap(existing, candidate));
    if (clash) {
      hardConflicts.push(
        `${candidate.day} ${candidate.timeSlot}: "${candidate.subject}" (${candidate.className}) overlaps "${clash.subject}" (${clash.className})`,
      );
      continue;
    }
    acceptedAcademic.push(candidate);
  }

  const studyBlocks = input.includeStudyBlocks
    ? weaveStudyBlocksForGaps({
        fixedSlots: acceptedAcademic,
        tasks: input.tasks ?? [],
        now: input.now ?? new Date(),
        dailyCapMins: input.dailyStudyCapMins ?? 90,
      })
    : [];

  const finalSlots = [...acceptedAcademic, ...studyBlocks].sort(
    (a, b) =>
      SCHEDULE_WEEK_DAYS.indexOf(a.day as (typeof SCHEDULE_WEEK_DAYS)[number]) -
        SCHEDULE_WEEK_DAYS.indexOf(b.day as (typeof SCHEDULE_WEEK_DAYS)[number]) ||
      a.startMin - b.startMin ||
      a.endMin - b.endMin ||
      a.subject.localeCompare(b.subject) ||
      (a.classId ?? "").localeCompare(b.classId ?? ""),
  );

  const entries: StudentArrangedSlotDto[] = finalSlots.map((s) => ({
    day: s.day,
    timeSlot: s.timeSlot,
    classId: s.classId || null,
    classLabel: s.className,
    subject: s.subject,
    room: s.room,
    kind: s.kind,
    batch: s.batch,
    generated: Boolean(s.generated),
  }));

  const prevKeys = new Set(
    (input.currentEntries ?? []).map((e) => `${e.day}|${e.timeSlot}|${e.subject}`),
  );
  const nextKeys = new Set(entries.map((e) => `${e.day}|${e.timeSlot}|${e.subject}`));
  let added = 0;
  let kept = 0;
  for (const k of nextKeys) {
    if (prevKeys.has(k)) kept += 1;
    else added += 1;
  }
  const removed = [...prevKeys].filter((k) => !nextKeys.has(k)).length;

  const matchedClasses = [...new Set(acceptedAcademic.map((s) => s.className))];
  const planHash = computeCanonicalPlanHash(entries);
  const studyNote = studyBlocks.length > 0 ? ` + ${studyBlocks.length} study blocks` : "";
  const summary =
    entries.length > 0
      ? `Arranged ${acceptedAcademic.length} class slots${studyNote} across ${matchedClasses.length} ${matchedClasses.length === 1 ? "class" : "classes"}.`
      : "No class schedule periods found across your joined classes yet.";

  return {
    arranged: entries.length > 0,
    needsInput,
    entries,
    hardConflicts,
    diff: { added, removed, kept },
    planHash,
    matchedClasses,
    summary,
  };
}
