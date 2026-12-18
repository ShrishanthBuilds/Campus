import { formatSemLabel } from "@smartcampus/contracts";
import type { PrismaClient } from "@smartcampus/database";
import { BadRequestError, NotFoundError } from "./errors.js";

/** Normalize user-entered section names cleanly ("c" -> "Section C", "AIML-A" -> "AIML-A"). */
export function normalizeCustomSectionName(raw: string): {
  readonly name: string;
  readonly code: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { name: "Section A", code: "A" };
  }
  const stripped = trimmed.replace(/^section\s+/i, "").trim();
  const display =
    /^section\s+/i.test(trimmed) || stripped.length > 3
      ? trimmed
      : `Section ${stripped.toUpperCase()}`;
  const code =
    (stripped || trimmed)
      .replace(/[^a-zA-Z0-9_-]+/g, "")
      .slice(0, 6)
      .toUpperCase() || "A";
  return { name: display, code };
}

export async function resolveSemesterIdForBranch(
  prisma: PrismaClient,
  input: {
    readonly branchId: string;
    readonly semesterId?: string | undefined;
    readonly semesterNumber?: number | undefined;
  },
): Promise<string> {
  if (input.semesterId) {
    const sem = await prisma.semester.findUnique({
      where: { id: input.semesterId },
      select: { id: true, branchId: true },
    });
    if (!sem || sem.branchId !== input.branchId) {
      throw new BadRequestError("Sem does not belong to the selected branch");
    }
    return sem.id;
  }
  if (input.semesterNumber) {
    const semesterCode = `SEM-${input.semesterNumber}`;
    const semesterName = formatSemLabel(`Sem ${input.semesterNumber}`);
    const existing = await prisma.semester.findFirst({
      where: { branchId: input.branchId, code: semesterCode, isActive: true },
      select: { id: true },
    });
    if (existing) return existing.id;

    const now = new Date();
    const endsAt = new Date(now);
    endsAt.setMonth(endsAt.getMonth() + 6);
    const created = await prisma.semester.create({
      data: {
        branchId: input.branchId,
        name: semesterName,
        code: semesterCode,
        academicYear: "",
        startsAt: now,
        endsAt,
        isActive: true,
      },
      select: { id: true },
    });
    return created.id;
  }
  throw new BadRequestError("Either semesterId or semesterNumber is required");
}

export async function resolveOrCreateSectionForSemester(
  prisma: PrismaClient,
  input: {
    readonly branchId: string;
    readonly semesterId: string;
    readonly sectionId?: string | undefined;
    readonly sectionName?: string | undefined;
  },
): Promise<string> {
  if (input.sectionId) {
    const section = await prisma.section.findUnique({
      where: { id: input.sectionId },
      select: { id: true, branchId: true, semesterId: true },
    });
    if (!section) {
      throw new NotFoundError("Selected section was not found");
    }
    if (section.branchId !== input.branchId || section.semesterId !== input.semesterId) {
      throw new BadRequestError("Section does not belong to the selected branch and sem");
    }
    return section.id;
  }

  const normalized = normalizeCustomSectionName(input.sectionName ?? "A");
  const existing = await prisma.section.findFirst({
    where: {
      branchId: input.branchId,
      semesterId: input.semesterId,
      OR: [
        { name: { equals: normalized.name, mode: "insensitive" } },
        { code: { equals: normalized.code, mode: "insensitive" } },
      ],
    },
    select: { id: true },
  });
  if (existing) return existing.id;

  const created = await prisma.section.create({
    data: {
      branchId: input.branchId,
      semesterId: input.semesterId,
      name: normalized.name,
      code: normalized.code,
    },
    select: { id: true },
  });
  return created.id;
}
