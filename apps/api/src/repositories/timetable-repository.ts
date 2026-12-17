import type { PrismaClient } from "@smartcampus/database";
import { TIMETABLE_SELECT, type VisibleTimetableEntry } from "../services/timetable.js";

export interface TeacherAssignmentScope {
  readonly subjectId: string;
  readonly sectionId: string;
  readonly branchId: string;
  readonly branchCode: string;
  readonly branchName: string;
  readonly sectionName: string;
  readonly sectionCode: string | null;
  readonly semesterId: string;
  readonly semesterName: string;
  readonly subjectCode: string;
  readonly subjectName: string;
}

export async function findSameDayTimetableSlots(
  prisma: PrismaClient,
  params: {
    readonly excludeId?: string;
    readonly sectionId: string;
    readonly teacherId: string | null;
    readonly dayOfWeek: number;
  },
) {
  return prisma.timetableEntry.findMany({
    where: {
      dayOfWeek: params.dayOfWeek,
      ...(params.excludeId === undefined ? {} : { id: { not: params.excludeId } }),
      OR: [
        { sectionId: params.sectionId },
        ...(params.teacherId === null ? [] : [{ teacherId: params.teacherId }]),
      ],
    },
    select: {
      id: true,
      sectionId: true,
      teacherId: true,
      startsAt: true,
      endsAt: true,
    },
  });
}

export async function fetchTeacherAssignments(
  prisma: PrismaClient,
  teacherId: string,
): Promise<TeacherAssignmentScope[]> {
  const rows = await prisma.teacherAssignment.findMany({
    where: { teacherId },
    include: {
      subject: { select: { id: true, name: true, code: true } },
      semester: { select: { id: true, name: true } },
      section: {
        select: {
          id: true,
          name: true,
          code: true,
          branchId: true,
          branch: { select: { code: true, name: true } },
        },
      },
    },
  });
  return rows.map((row) => ({
    subjectId: row.subjectId,
    sectionId: row.sectionId,
    branchId: row.section.branchId,
    branchCode: row.section.branch.code,
    branchName: row.section.branch.name,
    sectionName: row.section.name,
    sectionCode: row.section.code,
    semesterId: row.semesterId,
    semesterName: row.semester.name,
    subjectCode: row.subject.code,
    subjectName: row.subject.name,
  }));
}

export async function fetchSectionsAndEntriesForTeacher(
  prisma: PrismaClient,
  sectionIds: string[],
  dayOfWeek?: number,
): Promise<{
  sections: Array<{
    id: string;
    name: string;
    code: string | null;
    branch: { code: string };
    semester: { name: string };
  }>;
  entries: VisibleTimetableEntry[];
}> {
  if (sectionIds.length === 0) {
    return { sections: [], entries: [] };
  }
  const [sections, entries] = await Promise.all([
    prisma.section.findMany({
      where: { id: { in: sectionIds } },
      select: {
        id: true,
        name: true,
        code: true,
        branch: { select: { code: true } },
        semester: { select: { name: true } },
      },
    }),
    prisma.timetableEntry.findMany({
      where: {
        sectionId: { in: sectionIds },
        ...(dayOfWeek === undefined ? {} : { dayOfWeek }),
      },
      orderBy: [{ dayOfWeek: "asc" }, { startsAt: "asc" }],
      select: TIMETABLE_SELECT,
    }),
  ]);
  return { sections, entries };
}
