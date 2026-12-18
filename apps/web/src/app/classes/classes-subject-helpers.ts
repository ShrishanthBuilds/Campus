import type { ClassRoomDto } from "@smartcampus/contracts";

/**
 * Extracts distinct display subjects from classSubjects or timetable entries,
 * normalizing batch suffixes like `(B1)` and ignoring break rows.
 */
export function extractScheduleSubjectsFromEntries(
  classSubjects: readonly string[] = [],
  timetableEntries: ClassRoomDto["timetableEntries"] = [],
): string[] {
  const seen = new Map<string, string>();
  const addCandidate = (raw: string) => {
    const parts = raw.includes("/") ? raw.split("/") : [raw];
    for (const part of parts) {
      const cleaned = part
        .replace(/\((?:B\d+|Batch\s*\d+|Lab|Tutorial)\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      const key = cleaned.toLowerCase();
      if (
        !key ||
        key === "break" ||
        key === "tea break" ||
        key === "lunch break" ||
        key === "recess"
      ) {
        continue;
      }
      if (!seen.has(key)) seen.set(key, cleaned);
    }
  };
  for (const s of classSubjects) addCandidate(s);
  for (const entry of timetableEntries) addCandidate(entry.subject);
  return [...seen.values()];
}
