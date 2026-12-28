import type { AuthPrincipal } from "@smartcampus/auth";
import {
  formatSemLabel,
  type ClassRoomDto,
  type ClassTimetableTimingRow,
  type WhoCanEditInfo,
  type WhoCanPostResources,
  type WhoCanSendMessages,
} from "@smartcampus/contracts";
import type { PrismaClient } from "@smartcampus/database";
import { extractScheduleSubjectsFromEntries } from "../lib/teaching-subjects.js";
import { isClassTeacher } from "../routes/classes/shared.js";

export async function listClassesForPrincipal(prisma: PrismaClient, principal: AuthPrincipal) {
  const whereClause =
    principal.role === "admin"
      ? {}
      : principal.role === "teacher"
        ? {
            OR: [
              { teacherId: principal.userId },
              { teachers: { some: { teacherId: principal.userId } } },
            ],
          }
        : {
            OR: [
              { teacherId: principal.userId },
              { teachers: { some: { teacherId: principal.userId } } },
              { crId: principal.userId },
              { memberships: { some: { studentId: principal.userId } } },
            ],
          };

  const [classRows, teachersRaw] = await Promise.all([
    prisma.classRoom.findMany({
      where: whereClause,
      orderBy: { createdAt: "desc" },
      include: {
        college: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        teacher: { select: { id: true, name: true, email: true, publicCode: true } },
        teachers: {
          orderBy: { joinedAt: "asc" },
          include: {
            teacher: { select: { id: true, name: true, email: true, publicCode: true } },
          },
        },
        cr: { select: { id: true, name: true, email: true } },
        memberships: {
          include: {
            student: {
              select: {
                id: true,
                name: true,
                email: true,
                photoUrl: true,
                isProfilePublic: true,
              },
            },
          },
        },
      },
    }),
    principal.role === "admin" || principal.role === "teacher"
      ? prisma.user.findMany({
          where: { role: { name: "teacher" }, isActive: true, accountStatus: "active" },
          select: { id: true, name: true, email: true, publicCode: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const semesterIds = [
    ...new Set(
      classRows.map((c) => c.semesterId).filter((id): id is string => typeof id === "string"),
    ),
  ];
  const classIds = classRows.map((c) => c.id);

  const [semestersRaw, fileCounts, eventCounts, userAliases] = await Promise.all([
    semesterIds.length > 0
      ? prisma.semester.findMany({
          where: { id: { in: semesterIds } },
          select: { id: true, name: true },
        })
      : Promise.resolve([]),
    classIds.length > 0
      ? prisma.file.groupBy({
          by: ["classId"],
          where: { classId: { in: classIds }, status: "accepted" },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    classIds.length > 0
      ? prisma.event.groupBy({
          by: ["classId"],
          where: { classId: { in: classIds }, status: "published" },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    classIds.length > 0
      ? prisma.userClassAlias.findMany({
          where: { userId: principal.userId, classId: { in: classIds } },
          select: { classId: true, customName: true },
        })
      : Promise.resolve([]),
  ]);

  const aliasMap = new Map(userAliases.map((a) => [a.classId, a.customName]));
  const semesterMap = new Map(semestersRaw.map((s) => [s.id, s.name]));
  const fileMap = new Map(
    fileCounts
      .filter((f): f is typeof f & { classId: string } => typeof f.classId === "string")
      .map((f) => [f.classId, f._count._all]),
  );
  const eventMap = new Map(
    eventCounts
      .filter((e): e is typeof e & { classId: string } => typeof e.classId === "string")
      .map((e) => [e.classId, e._count._all]),
  );

  let totalStudents = 0;
  let totalFiles = 0;
  let totalEvents = 0;

  const classes: ClassRoomDto[] = classRows.map((c) => {
    const teacherCheck = isClassTeacher(c, principal.userId);
    const canManageClass = principal.role === "admin" || teacherCheck;
    const activeStudents = c.memberships.filter(
      (m) => m.status === "active" || m.status === "approved",
    ).length;
    const pendingStudents = c.memberships.filter((m) => m.status === "pending").length;
    const myMembership = c.memberships.find((m) => m.studentId === principal.userId) ?? null;
    const fCount = fileMap.get(c.id) ?? 0;
    const eCount = eventMap.get(c.id) ?? 0;

    totalStudents += activeStudents;
    totalFiles += fCount;
    totalEvents += eCount;

    const mergedTeachers = c.teachers.map((ct) => ({
      id: ct.teacher.id,
      displayName: ct.teacher.name,
      email: ct.teacher.email,
      publicCode: ct.teacher.publicCode,
      isOwner: ct.role === "owner" || c.teacherId === ct.teacher.id,
    }));
    if (c.teacher && !mergedTeachers.some((t) => t.id === c.teacher!.id)) {
      mergedTeachers.unshift({
        id: c.teacher.id,
        displayName: c.teacher.name,
        email: c.teacher.email,
        publicCode: c.teacher.publicCode,
        isOwner: true,
      });
    }

    const personalAlias = aliasMap.get(c.id) ?? null;
    const parsedTimings = Array.isArray(c.timetableTimings)
      ? (c.timetableTimings as unknown as ClassTimetableTimingRow[])
      : [];
    const classSubjects = extractScheduleSubjectsFromEntries(c.timetableJson);

    return {
      id: c.id,
      name: personalAlias ?? c.name,
      originalName: c.name,
      personalAlias,
      description: c.description ?? null,
      logoUrl: c.logoUrl ?? null,
      collegeId: c.collegeId,
      collegeName: c.college?.name ?? null,
      branchId: c.branchId,
      branchName: c.branch?.name ?? null,
      semesterId: c.semesterId,
      semesterLabel: c.semesterId ? formatSemLabel(semesterMap.get(c.semesterId)) || null : null,
      studentInviteCode: c.inviteCode,
      teacherInviteCode: canManageClass ? c.teacherInviteCode : null,
      permissions: {
        whoCanSendMessages: c.whoCanSendMessages as WhoCanSendMessages,
        whoCanEditInfo: c.whoCanEditInfo as WhoCanEditInfo,
        whoCanPostResources: c.whoCanPostResources as WhoCanPostResources,
      },
      classTeacher: c.teacher
        ? {
            id: c.teacher.id,
            displayName: c.teacher.name,
            email: c.teacher.email,
            publicCode: c.teacher.publicCode,
            isOwner: true,
          }
        : (mergedTeachers[0] ?? null),
      teachers: mergedTeachers,
      cr: c.cr
        ? {
            id: c.cr.id,
            displayName: c.cr.name,
            email: c.cr.email,
          }
        : null,
      memberCount: activeStudents,
      pendingMemberCount: canManageClass ? pendingStudents : null,
      pendingMembers: canManageClass
        ? c.memberships
            .filter((m) => m.status === "pending")
            .map((m) => ({
              id: m.id,
              studentId: m.studentId,
              studentName: m.student.name,
              studentEmail: m.student.email,
            }))
        : [],
      publicMembers: c.memberships
        .filter(
          (m) => (m.status === "active" || m.status === "approved") && m.student.isProfilePublic,
        )
        .map((m) => ({
          id: m.student.id,
          name: m.student.name,
          email: m.student.email,
          photoUrl: m.student.photoUrl,
        })),
      classMembers: canManageClass
        ? c.memberships
            .filter((m) => m.status === "active" || m.status === "approved")
            .map((m) => ({
              id: m.student.id,
              name: m.student.name,
              email: m.student.email,
              isProfilePublic: m.student.isProfilePublic,
              photoUrl: m.student.photoUrl,
              isCr: c.crId === m.student.id,
            }))
        : [],
      myMembershipStatus: myMembership?.status ?? null,
      isTeacherInClass: teacherCheck,
      isCrInClass: c.crId === principal.userId,
      fileCount: fCount,
      eventCount: eCount,
      timetableEntries: Array.isArray(c.timetableJson)
        ? (c.timetableJson as unknown as ClassRoomDto["timetableEntries"])
        : [],
      timetableTimings: parsedTimings,
      classSubjects,
      timetableSourceName: c.timetableSourceName,
      timetableUpdatedAt: c.timetableUpdatedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  });

  return {
    classes,
    teachers: teachersRaw.map((t) => ({
      id: t.id,
      displayName: t.name,
      email: t.email,
      publicCode: t.publicCode,
    })),
    summary: {
      classCount: classes.length,
      totalStudents,
      totalFiles,
      totalEvents,
    },
  };
}
