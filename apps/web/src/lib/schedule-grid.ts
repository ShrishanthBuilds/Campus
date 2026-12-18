export const SCHEDULE_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export interface PeriodSlot {
  readonly id: string;
  readonly label: string;
  readonly isBreak?: boolean;
}

export const DEFAULT_PERIOD_SLOTS: readonly PeriodSlot[] = [
  { id: "09:00-10:00", label: "09:00 – 10:00" },
  { id: "10:00-11:00", label: "10:00 – 11:00" },
  { id: "11:00-11:15", label: "11:00 – 11:15 (15 min Break)", isBreak: true },
  { id: "11:15-12:15", label: "11:15 – 12:15" },
  { id: "12:15-13:15", label: "12:15 – 13:15" },
  { id: "14:00-15:00", label: "14:00 – 15:00" },
  { id: "15:00-16:00", label: "15:00 – 16:00" },
];

export interface SubjectTint {
  readonly bg: string;
  readonly border: string;
}

export const SUBJECT_TINTS: readonly SubjectTint[] = [
  { bg: "rgba(20, 184, 166, 0.16)", border: "rgba(94, 234, 212, 0.42)" }, // teal
  { bg: "rgba(56, 189, 248, 0.16)", border: "rgba(125, 211, 252, 0.42)" }, // sky
  { bg: "rgba(129, 140, 248, 0.16)", border: "rgba(165, 180, 252, 0.42)" }, // indigo
  { bg: "rgba(251, 146, 60, 0.16)", border: "rgba(253, 186, 116, 0.42)" }, // orange
  { bg: "rgba(192, 132, 252, 0.16)", border: "rgba(216, 180, 254, 0.42)" }, // violet
  { bg: "rgba(52, 211, 153, 0.16)", border: "rgba(110, 231, 183, 0.42)" }, // emerald
  { bg: "rgba(251, 113, 133, 0.16)", border: "rgba(253, 164, 175, 0.42)" }, // rose
  { bg: "rgba(250, 204, 21, 0.15)", border: "rgba(253, 224, 71, 0.40)" }, // amber
  { bg: "rgba(232, 121, 249, 0.15)", border: "rgba(240, 171, 252, 0.40)" }, // fuchsia
  { bg: "rgba(163, 230, 53, 0.15)", border: "rgba(190, 242, 100, 0.40)" }, // lime
  { bg: "rgba(34, 211, 238, 0.16)", border: "rgba(103, 232, 249, 0.42)" }, // cyan
  { bg: "rgba(96, 165, 250, 0.16)", border: "rgba(147, 197, 253, 0.42)" }, // blue
  { bg: "rgba(244, 114, 182, 0.16)", border: "rgba(249, 168, 212, 0.42)" }, // pink
  { bg: "rgba(248, 113, 113, 0.16)", border: "rgba(252, 165, 165, 0.42)" }, // coral red
  { bg: "rgba(45, 212, 191, 0.16)", border: "rgba(153, 246, 228, 0.42)" }, // mint
  { bg: "rgba(167, 139, 250, 0.16)", border: "rgba(196, 181, 253, 0.42)" }, // purple
] as const;

function subjectKey(subject: string): string {
  return subject.trim().toLowerCase().replace(/\s+/g, " ");
}

function goldenTintForIndex(index: number): SubjectTint {
  if (index < SUBJECT_TINTS.length) {
    return SUBJECT_TINTS[index]!;
  }
  const hue = Math.round(((index * 137.508 + 25) % 360) * 10) / 10;
  return {
    bg: `hsla(${hue}, 78%, 54%, 0.16)`,
    border: `hsla(${hue}, 84%, 68%, 0.42)`,
  };
}

/**
 * Assigns a guaranteed-distinct color tint to every unique subject present in a schedule.
 */
export function buildSubjectTintMap(subjects: readonly string[]): Map<string, SubjectTint> {
  const unique = [...new Set(subjects.map(subjectKey).filter(Boolean))].sort();
  const map = new Map<string, SubjectTint>();
  unique.forEach((key, idx) => {
    map.set(key, goldenTintForIndex(idx));
  });
  return map;
}

export function getSubjectTint(
  subject: string,
  tintMap?: ReadonlyMap<string, SubjectTint>,
): SubjectTint {
  const key = subjectKey(subject);
  const mapped = key ? tintMap?.get(key) : undefined;
  if (mapped) return mapped;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.round((((hash >>> 0) % 360) + (key.charCodeAt(0) || 0) * 17) % 360);
  return {
    bg: `hsla(${hue}, 76%, 54%, 0.16)`,
    border: `hsla(${hue}, 82%, 68%, 0.42)`,
  };
}

export function normalizeScheduleDay(raw: string): string {
  const lower = raw.trim().toLowerCase();
  const match = SCHEDULE_DAYS.find((d) => d.toLowerCase().startsWith(lower.slice(0, 3)));
  return match ?? raw.trim();
}

function parseClockMinutes(hourRaw: number, minRaw: number, meridiem?: string): number {
  let hour = hourRaw;
  const med = meridiem?.toLowerCase();
  if (med === "pm" && hour < 12) {
    hour += 12;
  } else if (med === "am" && hour === 12) {
    hour = 0;
  } else if (!med && hour >= 1 && hour <= 6) {
    hour += 12;
  }
  return hour * 60 + minRaw;
}

function fmtMins(total: number): string {
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

export function normalizeScheduleTimeSlot(raw: string): string {
  const trimmed = raw.trim().replace(/[–—]/g, "-");
  const match =
    /^(\d{1,2})[:.](\d{2})\s*(AM|PM)?\s*(?:-|to)\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)?$/i.exec(trimmed);
  if (match) {
    const startMins = parseClockMinutes(Number(match[1]), Number(match[2]), match[3]);
    let endMins = parseClockMinutes(Number(match[4]), Number(match[5]), match[6]);
    if (!match[3] && !match[6] && endMins <= startMins && endMins < 12 * 60) {
      endMins += 12 * 60;
    }
    if (endMins > startMins) {
      return `${fmtMins(startMins)}-${fmtMins(endMins)}`;
    }
  }
  const compact = trimmed.replace(/\s+/g, "");
  const m = compact.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return compact;
  return `${m[1]!.padStart(2, "0")}:${m[2]}-${m[3]!.padStart(2, "0")}:${m[4]}`;
}

export function parseSlotRangeMinutes(slotId: string): [number, number] | null {
  const normalized = normalizeScheduleTimeSlot(slotId);
  const m = normalized.match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!m) return null;
  const start = Number(m[1]) * 60 + Number(m[2]);
  const end = Number(m[3]) * 60 + Number(m[4]);
  return end > start ? [start, end] : null;
}

export function formatSlotLabel(slotId: string, isBreak?: boolean): string {
  const normalized = normalizeScheduleTimeSlot(slotId);
  const pretty = normalized.replace("-", " – ");
  return isBreak ? `${pretty} (Break)` : pretty;
}

function startMinutesOfSlot(slotId: string): number {
  const range = parseSlotRangeMinutes(slotId);
  if (range) return range[0];
  const m = slotId.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 9999;
  return Number(m[1]) * 60 + Number(m[2]);
}

function isPartitionedCompositeSlot(
  candidateId: string,
  otherSlotIds: ReadonlySet<string>,
): boolean {
  const range = parseSlotRangeMinutes(candidateId);
  if (!range) return false;
  const [s0, s1] = range;
  const innerCount = [...otherSlotIds].filter((otherId) => {
    if (otherId === candidateId) return false;
    const r = parseSlotRangeMinutes(otherId);
    return r !== null && r[0] >= s0 && r[1] <= s1 && !(r[0] === s0 && r[1] === s1);
  }).length;
  return innerCount >= 2;
}

export interface CustomTimingRow {
  readonly id: string;
  readonly isBreak?: boolean;
  readonly replacedDefaultId?: string;
}

/**
 * Converts AI-extracted period & break timings into CustomTimingRow entries
 * that automatically replace conflicting default period slots.
 */
export function mergeAiTimingsToCustomRows(
  timings: ReadonlyArray<{
    readonly id: string;
    readonly isBreak?: boolean;
    readonly replacedDefaultId?: string;
  }>,
): CustomTimingRow[] {
  const clean: CustomTimingRow[] = [];
  const extractedIds = new Set<string>();
  for (const t of timings) {
    const id = normalizeScheduleTimeSlot(t.id);
    if (!id || extractedIds.has(id)) continue;
    extractedIds.add(id);
    clean.push({
      id,
      ...(t.isBreak ? { isBreak: true } : {}),
      ...(t.replacedDefaultId ? { replacedDefaultId: t.replacedDefaultId } : {}),
    });
  }
  if (extractedIds.size >= 2) {
    for (const def of DEFAULT_PERIOD_SLOTS) {
      if (!extractedIds.has(def.id)) {
        clean.push({ id: `__hidden__${def.id}`, replacedDefaultId: def.id });
      }
    }
  }
  return clean;
}

export function buildPeriodRowsForEntries(
  entries: ReadonlyArray<{ readonly timeSlot: string }>,
  customRows: ReadonlyArray<CustomTimingRow> = [],
): PeriodSlot[] {
  const customById = new Map<string, CustomTimingRow>();
  const hiddenDefaults = new Set<string>();
  for (const cr of customRows) {
    const id = normalizeScheduleTimeSlot(cr.id);
    if (!id) continue;
    customById.set(id, { ...cr, id });
    if (cr.replacedDefaultId) {
      hiddenDefaults.add(normalizeScheduleTimeSlot(cr.replacedDefaultId));
    }
  }

  const entryIds = new Set<string>();
  let hasCustomAfternoon = false;
  for (const e of entries) {
    const id = normalizeScheduleTimeSlot(e.timeSlot);
    if (!id) continue;
    entryIds.add(id);
    const range = parseSlotRangeMinutes(id);
    if (range && range[0] >= 13 * 60 + 30 && !DEFAULT_PERIOD_SLOTS.some((d) => d.id === id)) {
      hasCustomAfternoon = true;
    }
  }

  const baseDefaults = DEFAULT_PERIOD_SLOTS.filter((slot) => {
    if (hiddenDefaults.has(slot.id)) return false;
    if (
      hasCustomAfternoon &&
      !slot.isBreak &&
      startMinutesOfSlot(slot.id) >= 14 * 60 &&
      !entryIds.has(slot.id) &&
      !customById.has(slot.id)
    ) {
      return false;
    }
    return true;
  });

  const nonCompositeCandidateIds = new Set<string>();
  for (const d of baseDefaults) {
    if (!d.isBreak) nonCompositeCandidateIds.add(d.id);
  }
  for (const cr of customById.values()) {
    if (!cr.isBreak) nonCompositeCandidateIds.add(cr.id);
  }
  for (const eid of entryIds) {
    if (!customById.has(eid) && !baseDefaults.some((d) => d.id === eid)) {
      nonCompositeCandidateIds.add(eid);
    }
  }

  const rowsMap = new Map<string, PeriodSlot>();
  for (const d of baseDefaults) {
    rowsMap.set(d.id, d);
  }
  for (const cr of customById.values()) {
    rowsMap.set(cr.id, {
      id: cr.id,
      label: formatSlotLabel(cr.id, cr.isBreak),
      ...(cr.isBreak ? { isBreak: true } : {}),
    });
  }
  for (const eid of entryIds) {
    if (rowsMap.has(eid)) continue;
    // Do not spawn extra duplicate rows for merged multi-period blocks (e.g. 11:15-13:15 or 14:00-16:30)
    // when atomic rows already partition that span; they render with rowSpan!
    if (isPartitionedCompositeSlot(eid, nonCompositeCandidateIds)) {
      continue;
    }
    rowsMap.set(eid, {
      id: eid,
      label: formatSlotLabel(eid),
    });
  }

  return [...rowsMap.values()].sort(
    (a, b) => startMinutesOfSlot(a.id) - startMinutesOfSlot(b.id) || a.id.localeCompare(b.id),
  );
}

export type GridRenderCell<T> =
  | { readonly kind: "entry"; readonly item: T; readonly rowSpan: number }
  | { readonly kind: "covered" }
  | { readonly kind: "empty" };

export function buildGridSpanLayout<T extends { readonly day: string; readonly timeSlot: string }>(
  periodRows: readonly PeriodSlot[],
  items: readonly T[],
): Map<string, GridRenderCell<T>> {
  const layout = new Map<string, GridRenderCell<T>>();

  for (const day of SCHEDULE_DAYS) {
    const dayItems = items.filter((it) => normalizeScheduleDay(it.day) === day);
    const coveredIndices = new Set<number>();

    for (let rIdx = 0; rIdx < periodRows.length; rIdx += 1) {
      const row = periodRows[rIdx]!;
      const cellKey = `${day}|${row.id}`;
      if (row.isBreak) continue;
      if (coveredIndices.has(rIdx)) {
        layout.set(cellKey, { kind: "covered" });
        continue;
      }

      const exact = dayItems.find((it) => normalizeScheduleTimeSlot(it.timeSlot) === row.id);
      if (exact) {
        layout.set(cellKey, { kind: "entry", item: exact, rowSpan: 1 });
        continue;
      }

      // Check for a multi-period entry whose time interval begins at this row's start time
      const rowRange = parseSlotRangeMinutes(row.id);
      const spanning = rowRange
        ? dayItems.find((it) => {
            const r = parseSlotRangeMinutes(it.timeSlot);
            return r !== null && r[0] === rowRange[0] && r[1] > rowRange[1];
          })
        : undefined;

      if (spanning && rowRange) {
        const spanRange = parseSlotRangeMinutes(spanning.timeSlot)!;
        let rowSpan = 1;
        for (let k = rIdx + 1; k < periodRows.length; k += 1) {
          const nextRow = periodRows[k]!;
          if (nextRow.isBreak) break;
          const nr = parseSlotRangeMinutes(nextRow.id);
          if (!nr || nr[1] > spanRange[1]) break;
          coveredIndices.add(k);
          rowSpan += 1;
        }
        layout.set(cellKey, { kind: "entry", item: spanning, rowSpan });
      } else {
        layout.set(cellKey, { kind: "empty" });
      }
    }
  }

  return layout;
}
