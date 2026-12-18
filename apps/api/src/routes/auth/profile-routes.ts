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
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { computeUserLocks } from "../../lib/profile-locks.js";
import { validate, validated } from "../../lib/validation.js";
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
          branch: { select: { name: true } },
        },
      }),
    ]);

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
              subjects: user.teachingSubjects,
              classIds: user.teachingClassesCustom
                ? user.teachingClassIds
                : teacherClasses.map((c) => c.id),
              classesCustomized: user.teachingClassesCustom,
            },
            availableClasses: teacherClasses.map((c) => ({
              id: c.id,
              name: c.name,
              branchName: c.branch?.name ?? null,
              semesterName: c.semesterId ? (classSemNameById.get(c.semesterId) ?? null) : null,
            })),
          }
        : {}),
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
      })
      .optional(),
    academic: z
      .object({
        universityId: z.string().uuid(),
        collegeId: z.string().uuid(),
        branchId: z.string().uuid(),
        semesterId: z.string().uuid(),
        sectionId: z.string().uuid(),
        rollNumber: z.string().trim().min(1).max(64),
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

      if (body.academic) {
        const current = await buildUserProfileDetail(userId, authReq.principal!.branchIds);
        if (!current.locks.canEditAcademic) {
          throw new ForbiddenError(
            current.locks.academicLockReason ?? "College and academic details are locked.",
          );
        }

        const [university, college, section] = await Promise.all([
          options.prisma.university.findUnique({ where: { id: body.academic.universityId } }),
          options.prisma.college.findUnique({ where: { id: body.academic.collegeId } }),
          options.prisma.section.findUnique({
            where: { id: body.academic.sectionId },
            include: { branch: true },
          }),
        ]);
        if (!university || !college || !section) {
          throw new NotFoundError("Selected university, college, or section was not found.");
        }
        if (college.universityId !== body.academic.universityId) {
          throw new BadRequestError("College does not belong to the selected university.");
        }
        if (
          section.branchId !== body.academic.branchId ||
          section.semesterId !== body.academic.semesterId
        ) {
          throw new BadRequestError("Section does not belong to the selected branch and semester.");
        }
        if (section.branch.collegeId !== body.academic.collegeId) {
          throw new BadRequestError("Branch does not belong to the selected college.");
        }

        const rollOwner = await options.prisma.studentProfile.findUnique({
          where: {
            branchId_rollNumber: {
              branchId: body.academic.branchId,
              rollNumber: body.academic.rollNumber,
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

      const normalizedTeachingSubjects = body.teachingPreferences
        ? Array.from(
            new Map(
              body.teachingPreferences.subjects
                .map((s) => s.trim())
                .filter(Boolean)
                .map((s) => [s.toLowerCase(), s]),
            ).values(),
          )
        : undefined;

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
            ...(body.teachingPreferences?.classIds !== undefined
              ? { teachingClassIds: [...new Set(body.teachingPreferences.classIds)] }
              : {}),
            ...(body.teachingPreferences?.classesCustomized !== undefined
              ? { teachingClassesCustom: body.teachingPreferences.classesCustomized }
              : {}),
          },
        });

        if (body.academic) {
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
              data: { sectionId: body.academic.sectionId },
            });
          } else {
            await tx.enrollment.create({
              data: {
                studentId: userId,
                sectionId: body.academic.sectionId,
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
