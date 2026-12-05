import type { UserProfileLockStatus } from "@smartcampus/contracts";

export const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const SIX_MONTHS_MS = 180 * 24 * 60 * 60 * 1000;

export interface ComputeLocksInput {
  readonly userCreatedAt: Date;
  readonly studentProfileCreatedAt: Date | null;
  readonly isTeacherVerified: boolean;
  readonly activeClassJoinedAt: Date | null;
  readonly now?: Date;
}

/**
 * Compute academic-edit and class/association-leave lock status:
 * - Users have a 1-week (7-day) grace period from registration/joining to edit
 *   academic details or leave/switch a class, provided they have not yet been
 *   verified by a teacher.
 * - Once verified by a teacher OR after the 1-week grace period expires,
 *   college/academic details are locked, and leaving an association/class is
 *   locked for 6 months (180 days) from joining.
 */
export function computeUserLocks(input: ComputeLocksInput): UserProfileLockStatus {
  const now = input.now ?? new Date();
  const academicBase = input.studentProfileCreatedAt ?? input.userCreatedAt;
  const academicGraceEnds = new Date(academicBase.getTime() + ONE_WEEK_MS);
  const inAcademicGrace = now.getTime() < academicGraceEnds.getTime();

  let canEditAcademic = true;
  let academicLockReason: string | null = null;

  if (input.isTeacherVerified) {
    canEditAcademic = false;
    academicLockReason =
      "Your academic details are locked because your profile has been verified by a teacher.";
  } else if (input.studentProfileCreatedAt && !inAcademicGrace) {
    canEditAcademic = false;
    academicLockReason = `The 1-week grace period for modifying college and academic details ended on ${academicGraceEnds.toLocaleDateString()}.`;
  } else if (
    input.activeClassJoinedAt &&
    now.getTime() >= input.activeClassJoinedAt.getTime() + ONE_WEEK_MS
  ) {
    canEditAcademic = false;
    academicLockReason =
      "Your college and academic details are locked after the 1-week grace period following class join.";
  }

  let canLeaveClass = true;
  let classLeaveLockReason: string | null = null;
  let classGraceEndsAt: string | null = null;
  let classLockUntil: string | null = null;

  if (input.activeClassJoinedAt) {
    const classGraceEnds = new Date(input.activeClassJoinedAt.getTime() + ONE_WEEK_MS);
    const sixMonthEnds = new Date(input.activeClassJoinedAt.getTime() + SIX_MONTHS_MS);
    classGraceEndsAt = classGraceEnds.toISOString();
    classLockUntil = sixMonthEnds.toISOString();

    const inClassGrace = now.getTime() < classGraceEnds.getTime();
    const pastSixMonths = now.getTime() >= sixMonthEnds.getTime();

    if (pastSixMonths) {
      canLeaveClass = true;
    } else if (input.isTeacherVerified) {
      canLeaveClass = false;
      classLeaveLockReason = `Locked until ${sixMonthEnds.toLocaleDateString()} (6-month association lock after teacher verification).`;
    } else if (!inClassGrace) {
      canLeaveClass = false;
      classLeaveLockReason = `The 1-week grace period ended on ${classGraceEnds.toLocaleDateString()}. You cannot leave this association until ${sixMonthEnds.toLocaleDateString()} (6 months).`;
    }
  }

  return {
    canEditAcademic,
    academicLockReason,
    academicGraceEndsAt: academicGraceEnds.toISOString(),
    canLeaveClass,
    classLeaveLockReason,
    classGraceEndsAt,
    classLockUntil,
  };
}
