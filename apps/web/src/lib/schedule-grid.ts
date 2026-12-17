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

export const SUBJECT_TINTS = [
  { bg: "rgba(20, 184, 166, 0.14)", border: "rgba(94, 234, 212, 0.32)" },
  { bg: "rgba(56, 189, 248, 0.14)", border: "rgba(125, 211, 252, 0.32)" },
  { bg: "rgba(129, 140, 248, 0.14)", border: "rgba(165, 180, 252, 0.32)" },
  { bg: "rgba(192, 132, 252, 0.14)", border: "rgba(216, 180, 254, 0.32)" },
  { bg: "rgba(251, 191, 36, 0.13)", border: "rgba(253, 224, 71, 0.30)" },
  { bg: "rgba(52, 211, 153, 0.14)", border: "rgba(110, 231, 183, 0.32)" },
  { bg: "rgba(251, 113, 133, 0.13)", border: "rgba(253, 164, 175, 0.30)" },
] as const;

export function getSubjectTint(subject: string): { readonly bg: string; readonly border: string } {
  const key = subject.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_TINTS[hash % SUBJECT_TINTS.length]!;
}

export function normalizeScheduleDay(raw: string): string {
  const lower = raw.trim().toLowerCase();
  const match = SCHEDULE_DAYS.find((d) => d.toLowerCase().startsWith(lower.slice(0, 3)));
  return match ?? raw.trim();
}

export function normalizeScheduleTimeSlot(raw: string): string {
  const normalized = raw.trim().replace(/[–—]/g, "-").replace(/\s+/g, "");
  const m = normalized.match(/^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/);
  if (!m) return normalized;
  return `${m[1]!.padStart(2, "0")}:${m[2]}-${m[3]!.padStart(2, "0")}:${m[4]}`;
}

function startMinutesOfSlot(slotId: string): number {
  const m = slotId.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return 9999;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function buildPeriodRowsForEntries(
  entries: ReadonlyArray<{ readonly timeSlot: string }>,
): PeriodSlot[] {
  const known = new Set(DEFAULT_PERIOD_SLOTS.map((s) => s.id));
  const usedIds = new Set<string>();
  const extraIds = new Set<string>();
  let hasCustomAfternoon = false;

  for (const e of entries) {
    const id = normalizeScheduleTimeSlot(e.timeSlot);
    if (!id) continue;
    usedIds.add(id);
    if (!known.has(id)) {
      extraIds.add(id);
      if (startMinutesOfSlot(id) >= 13 * 60 + 30) {
        hasCustomAfternoon = true;
      }
    }
  }

  const baseRows = DEFAULT_PERIOD_SLOTS.filter((slot) => {
    if (
      hasCustomAfternoon &&
      !slot.isBreak &&
      startMinutesOfSlot(slot.id) >= 14 * 60 &&
      !usedIds.has(slot.id)
    ) {
      return false;
    }
    return true;
  });

  const extraRows: PeriodSlot[] = [...extraIds].map((id) => ({
    id,
    label: id.replace("-", " – "),
  }));

  return [...baseRows, ...extraRows].sort(
    (a, b) => startMinutesOfSlot(a.id) - startMinutesOfSlot(b.id) || a.id.localeCompare(b.id),
  );
}
