import type { Router } from "express";
import { z } from "zod";
import {
  success,
  type AuthMePayload,
  type UserProfileDetailPayload,
  type UserRole,
  type VerificationStatus,
  type WhatsAppAccountSummary,
} from "@smartcampus/contracts";
import { requireCsrfForCookieAuth } from "../../auth/csrf.js";
import { requireAuth } from "../../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../../authz/authorize.js";
import {
  resolveOrCreateSectionForSemester,
  resolveSemesterIdForBranch,
} from "../../lib/academic-resolvers.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { computeUserLocks } from "../../lib/profile-locks.js";
import {
  extractScheduleSubjectsFromEntries,
  matchManualSubjectsToSchedule,
} from "../../lib/teaching-subjects.js";
import { validate, validated } from "../../lib/validation.js";
import { expandClassEntriesToSlots } from "../../services/student-schedule-engine.js";
import type { AuthRouteContext } from "./shared.js";

export function registerProfileRoutes(router: Router, ctx: AuthRouteContext): void {
  const { options, nowFn } = ctx;
  router.get("/auth/me", requireAuth(), async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const auth = authReq.auth!;
    const principal = authReq.principal!;

    const user = await options.prisma.user.findUniqueOrThrow({
      where: { id: auth.userId },
      include: {
        role: true,
        whatsappAccounts: {
          where: { isVerified: true, revokedAt: null },
          take: 1,
        },
        teacherApprovals: {
          orderBy: { createdAt: "desc" },
          select: { status: true },
        },
      },
    });

    const wa = user.whatsappAccounts[0];
    const whatsappAccount: WhatsAppAccountSummary | null =
      wa === undefined
        ? null
        : {
            id: wa.id,
            phoneE164: wa.phoneE164,
            isVerified: wa.isVerified,
            verifiedAt: wa.verifiedAt?.toISOString() ?? null,
          };

    const teacherVerificationStatus = user.teacherApprovals.some((a) => a.status === "approved")
      ? ("approved" as const)
      : user.teacherApprovals.some((a) => a.status === "pending")
        ? ("pending" as const)
        : user.teacherApprovals.some((a) => a.status === "rejected")
          ? ("rejected" as const)
          : null;

    const payload: AuthMePayload = {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        photoUrl: user.photoUrl,
        role: user.role.name as UserRole,
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerified,
        isProfilePublic: user.isProfilePublic,
        tag: user.tag,
        bio: user.bio,
        githubUrl: user.githubUrl,
        linkedinUrl: user.linkedinUrl,
        branchIds: [...principal.branchIds],
        whatsappAccount,
        teacherVerificationStatus,
      },
    };
    res.status(200).json(success(payload));
  });

  router.patch(
    "/auth/profile/privacy",
    requireAuth(),
    requireCsrfForCookieAuth(options.webOrigin),
    validate({ body: z.object({ isProfilePublic: z.boolean() }) }),
    async (req, res) => {
      const userId = (req as AuthenticatedRequest).auth!.userId;
      const { body } = validated<{ body: { isProfilePublic: boolean } }>(req);
      const updated = await options.prisma.user.update({
        where: { id: userId },
        data: { isProfilePublic: body.isProfilePublic },
        select: { id: true, isProfilePublic: true },
      });
      res.status(200).json(success(updated));
    },
  );

  async function buildUserProfileDetail(
    userId: string,
    branchIds: readonly string[],
  ): Promise<UserProfileDetailPayload> {
    const [user, teacherClasses] = await Promise.all([
      options.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        include: {
          role: true,
          whatsappAccounts: {
            where: { isVerified: true, revokedAt: null },
            take: 1,
          },
          teacherApprovals: {
            orderBy: { createdAt: "desc" },
            select: { status: true },
          },
          studentProfile: {
            include: {
              university: { select: { id: true, name: true } },
              college: { select: { id: true, name: true } },
              branch: { select: { id: true, name: true } },
            },
          },
          enrollments: {
            where: { status: "active" },
            orderBy: { enrolledAt: "desc" },
            take: 1,
            include: { section: { select: { id: true, semesterId: true } } },
          },
          classMemberships: {
            where: { status: "approved" },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              class: {
                select: {
                  id: true,
                  name: true,
                  logoUrl: true,
                  branch: { select: { name: true } },
                },
              },
            },
          },
        },
      }),
      options.prisma.classRoom.findMany({
        where: {
          OR: [
            { teacherId: userId },
            { teachers: { some: { teacherId: userId } } },
            { crId: userId },
            {
              memberships: {
                some: { studentId: userId, status: { in: ["active", "approved"] } },
              },
            },
          ],
        },
        orderBy: { createdAt: "desc" },
        take: 60,
        select: {
          id: true,
          name: true,
          semesterId: true,
          timetableJson: true,
          branch: { select: { name: true } },
        },
      }),
    ]);

    const studentSchedulePrefs =
      user.role.name === "student" || user.role.name === "cr"
        ? await options.prisma.studentSchedulePref.findMany({
            where: { userId },
          })
        : [];
    const prefByClassId = new Map(studentSchedulePrefs.map((p) => [p.classId, p]));
    const expandedBatches =
      user.role.name === "student" || user.role.name === "cr"
        ? expandClassEntriesToSlots(
            teacherClasses.map((c) => ({
              classId: c.id,
              className: c.name,
              entries: Array.isArray(c.timetableJson)
                ? (c.timetableJson as Array<{
                    day: string;
                    timeSlot: string;
                    subject: string;
                    room: string | null;
                    teacherName: string | null;
                  }>)
                : [],
            })),
          ).batchesByClass
        : new Map();

    const classSemIds = [
      ...new Set(
        teacherClasses
          .map((c) => c.semesterId)
          .filter((id): id is string => typeof id === "string"),
      ),
    ];
    const classSemRows =
      classSemIds.length > 0
        ? await options.prisma.semester.findMany({
            where: { id: { in: classSemIds } },
            select: { id: true, name: true },
          })
        : [];
    const classSemNameById = new Map(classSemRows.map((s) => [s.id, s.name]));

    const wa = user.whatsappAccounts[0];
    const whatsappAccount: WhatsAppAccountSummary | null =
      wa === undefined
        ? null
        : {
            id: wa.id,
            phoneE164: wa.phoneE164,
            isVerified: wa.isVerified,
            verifiedAt: wa.verifiedAt?.toISOString() ?? null,
          };

    const teacherVerificationStatus = user.teacherApprovals.some((a) => a.status === "approved")
      ? ("approved" as const)
      : user.teacherApprovals.some((a) => a.status === "pending")
        ? ("pending" as const)
        : user.teacherApprovals.some((a) => a.status === "rejected")
          ? ("rejected" as const)
          : null;

    const enrollment = user.enrollments[0] ?? null;
    const membership = user.classMemberships[0] ?? null;
    const isTeacherVerified = enrollment?.verificationStatus === "verified";

    // Build per-class schedule subject inventory and auto-match teacher's manual subjects when class schedules are newly available
    const rawByClass =
      user.teachingClassSubjects &&
      typeof user.teachingClassSubjects === "object" &&
      !Array.isArray(user.teachingClassSubjects)
        ? (user.teachingClassSubjects as Record<string, unknown>)
        : {};
    const subjectsByClass: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(rawByClass)) {
      if (Array.isArray(v)) {
        subjectsByClass[k] = v.filter((item): item is string => typeof item === "string");
      }
    }
    const autoMatchedClasses: string[] = [];
    const scheduleSubjectsByClass = new Map<string, string[]>();
    for (const cls of teacherClasses) {
      const schedSubjs = extractScheduleSubjectsFromEntries(cls.timetableJson);
      scheduleSubjectsByClass.set(cls.id, schedSubjs);
      if (
        user.role.name === "teacher" &&
        schedSubjs.length > 0 &&
        (!subjectsByClass[cls.id] || subjectsByClass[cls.id]!.length === 0) &&
        user.teachingSubjects.length > 0
      ) {
        const matched = matchManualSubjectsToSchedule(user.teachingSubjects, schedSubjs);
        if (matched.length > 0) {
          subjectsByClass[cls.id] = matched;
          autoMatchedClasses.push(cls.name);
        }
      }
    }
    let effectiveTeachingSubjects = [...user.teachingSubjects];
    if (autoMatchedClasses.length > 0) {
      const mergedUnion = new Map<string, string>();
      for (const list of Object.values(subjectsByClass)) {
        for (const s of list) mergedUnion.set(s.toLowerCase(), s);
      }
      for (const s of user.teachingSubjects) {
        if (!mergedUnion.has(s.toLowerCase())) {
          mergedUnion.set(s.toLowerCase(), s);
        }
      }
      effectiveTeachingSubjects = [...mergedUnion.values()];
      await options.prisma.user
        .update({
          where: { id: user.id },
          data: {
            teachingClassSubjects: subjectsByClass as unknown as object,
            teachingSubjects: effectiveTeachingSubjects,
          },
        })
        .catch(() => undefined);
    }

    const locks = computeUserLocks({
      userCreatedAt: user.createdAt,
      studentProfileCreatedAt: user.studentProfile?.createdAt ?? null,
      isTeacherVerified,
      activeClassJoinedAt: membership?.createdAt ?? null,
      now: nowFn(),
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        photoUrl: user.photoUrl,
        role: user.role.name as UserRole,
        accountStatus: user.accountStatus,
        emailVerified: user.emailVerified,
        isProfilePublic: user.isProfilePublic,
        tag: user.tag,
        bio: user.bio,
        githubUrl: user.githubUrl,
        linkedinUrl: user.linkedinUrl,
        branchIds: [...branchIds],
        whatsappAccount,
        teacherVerificationStatus,
        createdAt: user.createdAt.toISOString(),
      },
      academic: user.studentProfile
        ? {
            universityId: user.studentProfile.universityId,
            universityName: user.studentProfile.university.name,
            collegeId: user.studentProfile.collegeId,
            collegeName: user.studentProfile.college.name,
            branchId: user.studentProfile.branchId,
            branchName: user.studentProfile.branch.name,
            rollNumber: user.studentProfile.rollNumber,
            semesterId: enrollment?.section.semesterId ?? null,
            sectionId: enrollment?.sectionId ?? null,
            verificationStatus: (enrollment?.verificationStatus as VerificationStatus) ?? null,
            verifiedAt: enrollment?.verifiedAt?.toISOString() ?? null,
          }
        : null,
      classMembership: membership
        ? {
            id: membership.id,
            classId: membership.classId,
            className: membership.class.name,
            branchName: membership.class.branch?.name ?? null,
            logoUrl: membership.class.logoUrl,
            status: membership.status,
            joinedAt: membership.createdAt.toISOString(),
          }
        : null,
      locks,
      ...(user.role.name === "teacher"
        ? {
            teachingPreferences: {
              subjects: effectiveTeachingSubjects,
              classIds: user.teachingClassesCustom
                ? user.teachingClassIds
                : teacherClasses.map((c) => c.id),
              classesCustomized: user.teachingClassesCustom,
              subjectsByClass,
              ...(autoMatchedClasses.length > 0 ? { autoMatchedClasses } : {}),
            },
            availableClasses: teacherClasses.map((c) => {
              const schedSubjs = scheduleSubjectsByClass.get(c.id) ?? [];
              return {
                id: c.id,
                name: c.name,
                branchName: c.branch?.name ?? null,
                semesterName: c.semesterId ? (classSemNameById.get(c.semesterId) ?? null) : null,
                hasSchedule: schedSubjs.length > 0,
                scheduleSubjects: schedSubjs,
              };
            }),
          }
        : {
            studentPreferences: {
              includeStudyBlocks: user.studentIncludeStudyBlocks,
              scheduleVersion: user.studentScheduleVersion,
              classPrefs: teacherClasses.map((c) => {
                const pref = prefByClassId.get(c.id);
                const batchInfo = expandedBatches.get(c.id);
                const availableBatches = batchInfo ? [...batchInfo.batches].sort() : [];
                return {
                  classId: c.id,
                  className: c.name,
                  batch: pref?.batch ?? null,
                  availableBatches,
                  electiveIds: pref?.electiveIds ?? [],
                };
              }),
            },
          }),
    };
  }

  router.get("/auth/profile", requireAuth(), async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const detail = await buildUserProfileDetail(authReq.auth!.userId, authReq.principal!.branchIds);
    res.status(200).json(success(detail));
  });

  const optionalUrlField = z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https?:\/\/.+/i.test(v), "URL must start with http:// or https://")
    .nullable()
    .optional();

  const updateProfileBodySchema = z.object({
    name: z.string().trim().min(1).max(120).optional(),
    photoUrl: z
      .string()
      .trim()
      .max(600000)
      .refine(
        (v) =>
          v === "" ||
          /^https?:\/\/.+/i.test(v) ||
          /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v),
        "Photo must be an http(s) URL or a valid image upload.",
      )
      .nullable()
      .optional(),
    tag: z.string().trim().max(60).nullable().optional(),
    bio: z.string().trim().max(500).nullable().optional(),
    githubUrl: optionalUrlField,
    linkedinUrl: optionalUrlField,
    isProfilePublic: z.boolean().optional(),
    teachingPreferences: z
      .object({
        subjects: z.array(z.string().trim().min(1).max(80)).max(30),
        classIds: z.array(z.string().uuid()).max(60).optional(),
        classesCustomized: z.boolean().optional(),
        subjectsByClass: z
          .record(z.string().uuid(), z.array(z.string().trim().min(1).max(80)).max(30))
          .optional(),
      })
      .optional(),
    studentPreferences: z
      .object({
        includeStudyBlocks: z.boolean().optional(),
        classPrefs: z
          .array(
            z.object({
              classId: z.string().uuid(),
              batch: z.string().trim().max(24).nullable(),
              electiveIds: z.array(z.string().trim().max(60)).max(20).optional(),
            }),
          )
          .max(40)
          .optional(),
      })
      .optional(),
    academic: z
      .object({
        universityId: z.string().uuid(),
        collegeId: z.string().uuid(),
        branchId: z.string().uuid(),
        semesterId: z.string().uuid().optional(),
        semesterNumber: z.coerce.number().int().min(1).max(99).optional(),
        sectionId: z.string().uuid().optional(),
        sectionName: z.string().trim().min(1).max(20).optional(),
        rollNumber: z.string().trim().min(1).max(64),
      })
      .refine((v) => Boolean(v.semesterId || v.semesterNumber), {
        message: "Either semesterId or semesterNumber is required.",
      })
      .refine((v) => Boolean(v.sectionId || v.sectionName), {
        message: "Either sectionId or sectionName is required.",
      })
      .optional(),
  });

  router.patch(
    "/auth/profile",
    requireAuth(),
    requireCsrfForCookieAuth(options.webOrigin),
    validate({ body: updateProfileBodySchema }),
    async (req, res) => {
      const authReq = req as AuthenticatedRequest;
      const userId = authReq.auth!.userId;
      const { body } = validated<{ body: z.infer<typeof updateProfileBodySchema> }>(req);

      let resolvedAcademicSectionId: string | undefined;
      if (body.academic) {
        const current = await buildUserProfileDetail(userId, authReq.principal!.branchIds);
        if (!current.locks.canEditAcademic) {
          throw new ForbiddenError(
            current.locks.academicLockReason ?? "College and academic details are locked.",
          );
        }

        const [university, college, branch] = await Promise.all([
          options.prisma.university.findUnique({ where: { id: body.academic.universityId } }),
          options.prisma.college.findUnique({ where: { id: body.academic.collegeId } }),
          options.prisma.branch.findUnique({ where: { id: body.academic.branchId } }),
        ]);
        if (!university || !college || !branch) {
          throw new NotFoundError("Selected university, college, or branch was not found.");
        }
        if (college.universityId !== body.academic.universityId) {
          throw new BadRequestError("College does not belong to the selected university.");
        }
        if (branch.collegeId !== body.academic.collegeId) {
          throw new BadRequestError("Branch does not belong to the selected college.");
        }

        const resolvedSemId = await resolveSemesterIdForBranch(options.prisma, {
          branchId: body.academic.branchId,
          semesterId: body.academic.semesterId,
          semesterNumber: body.academic.semesterNumber,
        });
        resolvedAcademicSectionId = await resolveOrCreateSectionForSemester(options.prisma, {
          branchId: body.academic.branchId,
          semesterId: resolvedSemId,
          sectionId: body.academic.sectionId,
          sectionName: body.academic.sectionName,
        });

        const normalizedRollNumber = body.academic.rollNumber.trim().toUpperCase();
        body.academic.rollNumber = normalizedRollNumber;
        const rollOwner = await options.prisma.studentProfile.findFirst({
          where: {
            branchId: body.academic.branchId,
            rollNumber: {
              equals: normalizedRollNumber,
              mode: "insensitive",
            },
          },
        });
        if (rollOwner && rollOwner.userId !== userId) {
          throw new ConflictError("Roll number is already registered in this branch.");
        }
      }

      const normOptional = (v: string | null | undefined): string | null | undefined => {
        if (v === undefined) return undefined;
        return v === null || v === "" ? null : v;
      };

      let normalizedTeachingSubjects = body.teachingPreferences
        ? Array.from(
            new Map(
              body.teachingPreferences.subjects
                .map((s) => s.trim())
                .filter(Boolean)
                .map((s) => [s.toLowerCase(), s]),
            ).values(),
          )
        : undefined;

      let normalizedSubjectsByClass: Record<string, string[]> | undefined;
      if (body.teachingPreferences) {
        const joinedClasses = await options.prisma.classRoom.findMany({
          where: {
            OR: [{ teacherId: userId }, { teachers: { some: { teacherId: userId } } }],
          },
          select: { id: true, timetableJson: true },
        });
        const schedByClass = new Map<string, string[]>();
        const allAllowedScheduleSubjects = new Map<string, string>();
        let anyMissingSchedule = joinedClasses.length === 0;
        for (const c of joinedClasses) {
          const list = extractScheduleSubjectsFromEntries(c.timetableJson);
          schedByClass.set(c.id, list);
          if (list.length === 0) anyMissingSchedule = true;
          for (const s of list) allAllowedScheduleSubjects.set(s.toLowerCase(), s);
        }

        if (body.teachingPreferences.subjectsByClass) {
          normalizedSubjectsByClass = {};
          for (const [cid, list] of Object.entries(body.teachingPreferences.subjectsByClass)) {
            const allowed = schedByClass.get(cid);
            if (!allowed) continue;
            if (allowed.length > 0) {
              const allowedLower = new Map(allowed.map((a) => [a.toLowerCase(), a]));
              const filtered = list
                .map((s) => allowedLower.get(s.trim().toLowerCase()))
                .filter((s): s is string => typeof s === "string");
              normalizedSubjectsByClass[cid] = [...new Set(filtered)];
            } else {
              normalizedSubjectsByClass[cid] = [
                ...new Map(
                  list
                    .map((s) => s.trim())
                    .filter(Boolean)
                    .map((s) => [s.toLowerCase(), s]),
                ).values(),
              ];
            }
          }
          // Rebuild overall teachingSubjects union if per-class selections are present
          const combined = new Map<string, string>();
          for (const list of Object.values(normalizedSubjectsByClass)) {
            for (const s of list) combined.set(s.toLowerCase(), s);
          }
          for (const s of normalizedTeachingSubjects ?? []) {
            if (
              allAllowedScheduleSubjects.size === 0 ||
              anyMissingSchedule ||
              allAllowedScheduleSubjects.has(s.toLowerCase())
            ) {
              combined.set(s.toLowerCase(), allAllowedScheduleSubjects.get(s.toLowerCase()) ?? s);
            }
          }
          normalizedTeachingSubjects = [...combined.values()];
        } else if (
          !anyMissingSchedule &&
          allAllowedScheduleSubjects.size > 0 &&
          normalizedTeachingSubjects
        ) {
          const invalid = normalizedTeachingSubjects.filter(
            (s) => !allAllowedScheduleSubjects.has(s.toLowerCase()),
          );
          if (invalid.length > 0) {
            throw new BadRequestError(
              `Choose subjects from your joined class schedules (${invalid.join(", ")} not found).`,
            );
          }
          normalizedTeachingSubjects = normalizedTeachingSubjects.map(
            (s) => allAllowedScheduleSubjects.get(s.toLowerCase()) ?? s,
          );
        }
      }

      await options.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.photoUrl !== undefined ? { photoUrl: normOptional(body.photoUrl) } : {}),
            ...(body.tag !== undefined ? { tag: normOptional(body.tag) } : {}),
            ...(body.bio !== undefined ? { bio: normOptional(body.bio) } : {}),
            ...(body.githubUrl !== undefined ? { githubUrl: normOptional(body.githubUrl) } : {}),
            ...(body.linkedinUrl !== undefined
              ? { linkedinUrl: normOptional(body.linkedinUrl) }
              : {}),
            ...(body.isProfilePublic !== undefined
              ? { isProfilePublic: body.isProfilePublic }
              : {}),
            ...(normalizedTeachingSubjects !== undefined
              ? { teachingSubjects: normalizedTeachingSubjects }
              : {}),
            ...(normalizedSubjectsByClass !== undefined
              ? { teachingClassSubjects: normalizedSubjectsByClass as unknown as object }
              : {}),
            ...(body.teachingPreferences?.classIds !== undefined
              ? { teachingClassIds: [...new Set(body.teachingPreferences.classIds)] }
              : {}),
            ...(body.teachingPreferences?.classesCustomized !== undefined
              ? { teachingClassesCustom: body.teachingPreferences.classesCustomized }
              : {}),
            ...(body.studentPreferences?.includeStudyBlocks !== undefined
              ? { studentIncludeStudyBlocks: body.studentPreferences.includeStudyBlocks }
              : {}),
          },
        });

        if (body.studentPreferences?.classPrefs) {
          for (const cp of body.studentPreferences.classPrefs) {
            await tx.studentSchedulePref.upsert({
              where: { userId_classId: { userId, classId: cp.classId } },
              create: {
                userId,
                classId: cp.classId,
                batch: cp.batch,
                electiveIds: cp.electiveIds ?? [],
              },
              update: {
                batch: cp.batch,
                ...(cp.electiveIds !== undefined ? { electiveIds: cp.electiveIds } : {}),
                version: { increment: 1 },
              },
            });
          }
        }

        if (body.academic && resolvedAcademicSectionId) {
          await tx.studentProfile.upsert({
            where: { userId },
            update: {
              universityId: body.academic.universityId,
              collegeId: body.academic.collegeId,
              branchId: body.academic.branchId,
              rollNumber: body.academic.rollNumber,
            },
            create: {
              userId,
              universityId: body.academic.universityId,
              collegeId: body.academic.collegeId,
              branchId: body.academic.branchId,
              rollNumber: body.academic.rollNumber,
            },
          });

          const existingEnrollment = await tx.enrollment.findFirst({
            where: { studentId: userId, status: "active" },
            orderBy: { enrolledAt: "desc" },
          });
          if (existingEnrollment) {
            await tx.enrollment.update({
              where: { id: existingEnrollment.id },
              data: { sectionId: resolvedAcademicSectionId },
            });
          } else {
            await tx.enrollment.create({
              data: {
                studentId: userId,
                sectionId: resolvedAcademicSectionId,
                status: "active",
                verificationStatus: "pending",
              },
            });
          }
        }
      });

      const updated = await buildUserProfileDetail(userId, authReq.principal!.branchIds);
      res.status(200).json(success(updated));
    },
  );
}
