import { createPrincipal, type AuthPrincipal, type Role } from "@smartcampus/auth";
import type { PrismaClient } from "../generated/prisma/client.js";

/** Raised when a principal cannot be resolved (unknown or deactivated user). */
export class PrincipalResolutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrincipalResolutionError";
  }
}

/**
 * Resolve the server-side scope of a user.
 *
 * The scope is **always** derived from the database — never from a client
 * request — so a caller cannot widen their own permissions (AGENTS.md §4).
 *
 *   - admin  → unrestricted.
 *   - teacher→ the subjects, sections, and semesters of their assignments & taught classes.
 *   - cr     → the represented/joined class and its subjects.
 *   - student→ the sections/classes they are enrolled in and the subjects those
 *              sections offer.
 */
export async function resolvePrincipal(
  prisma: PrismaClient,
  userId: string,
): Promise<AuthPrincipal> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      role: true,
      enrollments: {
        where: { status: "active", verificationStatus: "verified" },
        include: { section: { include: { subjectLinks: true, branch: true } } },
      },
      teacherApprovals: {
        where: { status: "approved" },
        select: { branchId: true, branch: { select: { collegeId: true } } },
      },
      teaching: {
        include: { section: { include: { branch: true } } },
      },
      taughtClasses: {
        select: { branchId: true, semesterId: true, collegeId: true },
      },
      coTaughtClasses: {
        select: { class: { select: { branchId: true, semesterId: true, collegeId: true } } },
      },
      classMemberships: {
        where: { status: { in: ["active", "approved"] } },
        select: { class: { select: { branchId: true, semesterId: true, collegeId: true } } },
      },
      crClasses: {
        select: { branchId: true, semesterId: true, collegeId: true },
      },
    },
  });

  if (user === null) {
    throw new PrincipalResolutionError(`Unknown user "${userId}"`);
  }
  if (!user.isActive || user.accountStatus !== "active") {
    throw new PrincipalResolutionError(`User "${userId}" is not active`);
  }

  const role = user.role.name as Role;

  if (role === "admin") {
    return createPrincipal({ userId: user.id, role });
  }

  if (role === "teacher") {
    const approvedBranchIds = unique(user.teacherApprovals.map((approval) => approval.branchId));
    const approvedBranchSet = new Set(approvedBranchIds);
    const approvedCollegeIds = unique(
      user.teacherApprovals
        .map((approval) => approval.branch?.collegeId)
        .filter((id): id is string => typeof id === "string"),
    );
    const approvedTeaching = user.teaching.filter((assignment) =>
      approvedBranchSet.has(assignment.section.branchId),
    );
    const classBranches = [
      ...user.taughtClasses.map((c) => c.branchId),
      ...user.coTaughtClasses.map((c) => c.class.branchId),
    ].filter((id): id is string => typeof id === "string");
    const classColleges = [
      ...user.taughtClasses.map((c) => c.collegeId),
      ...user.coTaughtClasses.map((c) => c.class.collegeId),
    ].filter((id): id is string => typeof id === "string");
    const classSemesters = [
      ...user.taughtClasses.map((c) => c.semesterId),
      ...user.coTaughtClasses.map((c) => c.class.semesterId),
    ].filter((id): id is string => typeof id === "string");
    return createPrincipal({
      userId: user.id,
      role,
      subjectIds: unique(approvedTeaching.map((assignment) => assignment.subjectId)),
      sectionIds: unique(approvedTeaching.map((assignment) => assignment.sectionId)),
      semesterIds: unique([
        ...approvedTeaching.map((assignment) => assignment.semesterId),
        ...classSemesters,
      ]),
      branchIds: unique([
        ...approvedTeaching.map((assignment) => assignment.section.branchId),
        ...approvedBranchIds,
        ...classBranches,
      ]),
      collegeIds: unique([
        ...approvedTeaching.map((assignment) => assignment.section.branch.collegeId),
        ...approvedCollegeIds,
        ...classColleges,
      ]),
    });
  }

  // Student / CR
  const subjectIds = unique(
    user.enrollments.flatMap((enrollment) =>
      enrollment.section.subjectLinks.map((link) => link.subjectId),
    ),
  );
  const memberships = user.classMemberships ?? [];
  const crClassRows = user.crClasses ?? [];
  const membershipBranches = memberships
    .map((m) => m.class?.branchId)
    .filter((id): id is string => typeof id === "string");
  const membershipSemesters = memberships
    .map((m) => m.class?.semesterId)
    .filter((id): id is string => typeof id === "string");
  const membershipColleges = memberships
    .map((m) => m.class?.collegeId)
    .filter((id): id is string => typeof id === "string");
  const crBranches = crClassRows
    .map((c) => c.branchId)
    .filter((id): id is string => typeof id === "string");
  const crSemesters = crClassRows
    .map((c) => c.semesterId)
    .filter((id): id is string => typeof id === "string");
  const crColleges = crClassRows
    .map((c) => c.collegeId)
    .filter((id): id is string => typeof id === "string");

  return createPrincipal({
    userId: user.id,
    role,
    sectionIds: unique(user.enrollments.map((enrollment) => enrollment.sectionId)),
    semesterIds: unique([
      ...user.enrollments.map((enrollment) => enrollment.section.semesterId),
      ...membershipSemesters,
      ...crSemesters,
    ]),
    subjectIds,
    branchIds: unique([
      ...user.enrollments.map((enrollment) => enrollment.section.branchId),
      ...membershipBranches,
      ...crBranches,
    ]),
    collegeIds: unique([
      ...user.enrollments.map((enrollment) => enrollment.section.branch.collegeId),
      ...membershipColleges,
      ...crColleges,
    ]),
  });
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}
