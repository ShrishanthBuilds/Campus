import type { AuthPrincipal } from "@smartcampus/auth";
import type { PrismaClient } from "@smartcampus/database";
import { NotFoundError } from "./errors.js";

export interface ScopedClassInfo {
  readonly id: string;
  readonly name: string;
  readonly whoCanPostResources: string;
  readonly branchId: string | null;
  readonly teacherId: string | null;
  readonly crId: string | null;
  readonly isTeacherInClass: boolean;
  readonly isCrInClass: boolean;
  readonly isApprovedMember: boolean;
}

export interface NotesClassScopeContext {
  readonly allowedClassIds: Set<string>;
  readonly classesById: Map<string, ScopedClassInfo>;
  readonly classList: ScopedClassInfo[];
}

export function canUploadToClassInfo(principal: AuthPrincipal, cls: ScopedClassInfo): boolean {
  if (principal.role === "admin") return true;
  if (principal.role === "teacher" && cls.isTeacherInClass) return true;
  if (principal.role === "cr" && cls.isCrInClass) {
    return cls.whoCanPostResources !== "teachers_only";
  }
  if ((principal.role === "student" || principal.role === "cr") && cls.isApprovedMember) {
    return cls.whoCanPostResources === "everyone";
  }
  return false;
}

/**
 * Resolve every ClassRoom the caller may read or interact with.
 * Returns empty collections gracefully if the underlying Prisma mock lacks `classRoom`.
 */
export async function resolveNotesClassScope(
  prisma: PrismaClient,
  principal: AuthPrincipal,
): Promise<NotesClassScopeContext> {
  const classRoomRepo = (prisma as unknown as { classRoom?: PrismaClient["classRoom"] }).classRoom;
  if (!classRoomRepo || typeof classRoomRepo.findMany !== "function") {
    return {
      allowedClassIds: new Set<string>(),
      classesById: new Map<string, ScopedClassInfo>(),
      classList: [],
    };
  }

  const rows = await classRoomRepo.findMany({
    where:
      principal.role === "admin"
        ? {}
        : {
            OR: [
              { teacherId: principal.userId },
              { teachers: { some: { teacherId: principal.userId } } },
              { crId: principal.userId },
              {
                memberships: {
                  some: {
                    studentId: principal.userId,
                    status: { in: ["active", "approved"] },
                  },
                },
              },
            ],
          },
    orderBy: { createdAt: "desc" },
    take: 80,
    select: {
      id: true,
      name: true,
      whoCanPostResources: true,
      branchId: true,
      teacherId: true,
      crId: true,
      teachers: { select: { teacherId: true } },
      memberships: {
        where: {
          studentId: principal.userId,
          status: { in: ["active", "approved"] },
        },
        select: { studentId: true },
      },
    },
  });

  const classesById = new Map<string, ScopedClassInfo>();
  const classList: ScopedClassInfo[] = [];
  for (const row of rows) {
    const isTeacherInClass =
      row.teacherId === principal.userId ||
      (Array.isArray(row.teachers) && row.teachers.some((t) => t.teacherId === principal.userId));
    const isCrInClass = row.crId === principal.userId;
    const isApprovedMember = Array.isArray(row.memberships) && row.memberships.length > 0;
    const info: ScopedClassInfo = {
      id: row.id,
      name: row.name,
      whoCanPostResources: row.whoCanPostResources ?? "everyone",
      branchId: row.branchId,
      teacherId: row.teacherId,
      crId: row.crId,
      isTeacherInClass,
      isCrInClass,
      isApprovedMember,
    };
    classesById.set(row.id, info);
    classList.push(info);
  }

  return {
    allowedClassIds: new Set(classList.map((c) => c.id)),
    classesById,
    classList,
  };
}

/**
 * Enforce strict BOLA class-membership isolation on a file record.
 * Throws 404 (not 403) when the file belongs to another class so its existence is never disclosed.
 */
export function assertFileVisibleInClassScope(
  principal: AuthPrincipal,
  file: { readonly classId: string | null },
  scope: NotesClassScopeContext,
): void {
  if (principal.role === "admin") return;
  if (file.classId !== null && !scope.allowedClassIds.has(file.classId)) {
    throw new NotFoundError("Resource not found");
  }
}
