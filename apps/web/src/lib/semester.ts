export { formatSemLabel } from "@smartcampus/contracts";

export const BUILTIN_SEMESTER_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

export function parseSemesterNumber(sem: {
  readonly code: string;
  readonly name: string;
}): number | null {
  const m = sem.code.match(/(\d+)/) ?? sem.name.match(/(\d+)/);
  if (!m) return null;
  const n = Number.parseInt(m[1]!, 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}
