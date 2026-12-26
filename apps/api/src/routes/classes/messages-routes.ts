import type { Router } from "express";
import { z } from "zod";
import { success, type ClassMessageDto, type UserRole } from "@smartcampus/contracts";
import { type AuthenticatedRequest } from "../../authz/authorize.js";
import { requireAuth } from "../../auth/session-middleware.js";
import { BadRequestError, ForbiddenError, NotFoundError } from "../../lib/errors.js";
import { validate, validated } from "../../lib/validation.js";
import { sharedRealtimeBus } from "../../services/realtime-bus.js";
import {
  classParamSchema,
  isClassTeacher,
  isSafeAttachmentUrl,
  type ClassesRouteContext,
} from "./shared.js";

const sendMessageBodySchema = z.object({
  body: z.string().trim().min(1).max(2000),
  attachmentUrl: z
    .string()
    .trim()
    .max(1_500_000)
    .refine(
      isSafeAttachmentUrl,
      "Attachment URL must be an http(s) URL, relative path, or safe image/PDF data URL.",
    )
    .nullable()
    .optional(),
  attachmentName: z.string().trim().max(240).nullable().optional(),
  attachmentType: z.string().trim().max(60).nullable().optional(),
  linkedResourceId: z.string().uuid().nullable().optional(),
});

export function registerClassMessageRoutes(router: Router, ctx: ClassesRouteContext): void {
  const { options, csrf, attachPrincipal } = ctx;

  async function resolveClassMemberAccess(classId: string, userId: string, role: string) {
    const cls = await options.prisma.classRoom.findUnique({
      where: { id: classId },
      include: {
        teachers: { select: { teacherId: true } },
        memberships: {
          where: { studentId: userId, status: { in: ["active", "approved"] } },
          select: { id: true },
        },
      },
    });
    if (!cls) throw new NotFoundError("Class not found");

    const teacherInClass = isClassTeacher(cls, userId);
    const crInClass = cls.crId === userId;
    const studentInClass = cls.memberships.length > 0;
    const isAdmin = role === "admin";

    if (!isAdmin && !teacherInClass && !crInClass && !studentInClass) {
      throw new ForbiddenError("You are not a member of this class.");
    }

    return { cls, teacherInClass, crInClass, isAdmin };
  }

  router.get(
    "/classes/:classId/messages",
    requireAuth(),
    attachPrincipal,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const { cls, teacherInClass, crInClass, isAdmin } = await resolveClassMemberAccess(
        params.classId,
        principal.userId,
        principal.role,
      );

      const rows = (
        await options.prisma.classMessage.findMany({
          where: { classId: cls.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 250,
          include: {
            sender: {
              select: {
                id: true,
                name: true,
                photoUrl: true,
                role: { select: { name: true } },
              },
            },
          },
        })
      ).reverse();

      const messages: ClassMessageDto[] = rows.map((m) => ({
        id: m.id,
        classId: m.classId,
        senderId: m.senderId,
        senderName: m.sender.name,
        senderRole: (cls.crId === m.senderId ? "cr" : m.sender.role.name) as UserRole,
        senderPhotoUrl: m.sender.photoUrl,
        body: m.body,
        attachmentUrl: m.attachmentUrl,
        attachmentName: m.attachmentName,
        attachmentType: m.attachmentType,
        linkedResourceId: m.linkedResourceId,
        createdAt: m.createdAt.toISOString(),
      }));

      const canSendMessages =
        isAdmin ||
        teacherInClass ||
        cls.whoCanSendMessages === "everyone" ||
        (cls.whoCanSendMessages === "teachers_cr" && crInClass);

      res.status(200).json(
        success({
          messages,
          canSendMessages,
          permissions: {
            whoCanSendMessages: cls.whoCanSendMessages,
            whoCanEditInfo: cls.whoCanEditInfo,
            whoCanPostResources: cls.whoCanPostResources,
          },
        }),
      );
    },
  );

  router.post(
    "/classes/:classId/messages",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: classParamSchema, body: sendMessageBodySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params, body } = validated<{
        params: z.infer<typeof classParamSchema>;
        body: z.infer<typeof sendMessageBodySchema>;
      }>(req);

      const { cls, teacherInClass, crInClass, isAdmin } = await resolveClassMemberAccess(
        params.classId,
        principal.userId,
        principal.role,
      );

      if (!isAdmin && !teacherInClass) {
        if (cls.whoCanSendMessages === "teachers_only") {
          throw new ForbiddenError("Only teachers can send messages in this class.");
        }
        if (cls.whoCanSendMessages === "teachers_cr" && !crInClass) {
          throw new ForbiddenError(
            "Only teachers and the Class CR can send messages in this class.",
          );
        }
      }

      if ((body.attachmentUrl || body.linkedResourceId) && !isAdmin && !teacherInClass) {
        if (cls.whoCanPostResources === "teachers_only") {
          throw new ForbiddenError("Only teachers can attach resources in this class.");
        }
        if (cls.whoCanPostResources === "teachers_cr" && !crInClass) {
          throw new ForbiddenError(
            "Only teachers and the Class CR can attach resources in this class.",
          );
        }
      }

      if (body.linkedResourceId) {
        const linkedFile = await options.prisma.file.findUnique({
          where: { id: body.linkedResourceId },
          select: { id: true, classId: true, status: true },
        });
        if (!linkedFile || linkedFile.status !== "accepted" || linkedFile.classId !== cls.id) {
          throw new BadRequestError("Linked resource does not belong to this class.");
        }
      }

      const created = await options.prisma.classMessage.create({
        data: {
          classId: cls.id,
          senderId: principal.userId,
          body: body.body,
          attachmentUrl: body.attachmentUrl ?? null,
          attachmentName: body.attachmentName ?? null,
          attachmentType: body.attachmentType ?? null,
          linkedResourceId: body.linkedResourceId ?? null,
        },
        include: {
          sender: {
            select: {
              id: true,
              name: true,
              photoUrl: true,
              role: { select: { name: true } },
            },
          },
        },
      });

      const dto: ClassMessageDto = {
        id: created.id,
        classId: created.classId,
        senderId: created.senderId,
        senderName: created.sender.name,
        senderRole: (cls.crId === created.senderId ? "cr" : created.sender.role.name) as UserRole,
        senderPhotoUrl: created.sender.photoUrl,
        body: created.body,
        attachmentUrl: created.attachmentUrl,
        attachmentName: created.attachmentName,
        attachmentType: created.attachmentType,
        linkedResourceId: created.linkedResourceId,
        createdAt: created.createdAt.toISOString(),
      };

      sharedRealtimeBus.emitClassEvent(cls.id, "class.message", { message: dto });
      res.status(201).json(success({ message: dto }));
    },
  );

  router.get(
    "/classes/:classId/stream",
    requireAuth(),
    attachPrincipal,
    validate({ params: classParamSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      const { params } = validated<{ params: z.infer<typeof classParamSchema> }>(req);

      const { cls } = await resolveClassMemberAccess(
        params.classId,
        principal.userId,
        principal.role,
      );

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      let cleaned = false;
      let keepalive: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        if (keepalive) {
          clearInterval(keepalive);
          keepalive = null;
        }
        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }
      };

      const safeWrite = (chunk: string) => {
        if (cleaned || res.writableEnded || res.destroyed) {
          cleanup();
          return;
        }
        try {
          res.write(chunk);
        } catch {
          cleanup();
        }
      };

      safeWrite(`event: connected\ndata: ${JSON.stringify({ classId: cls.id })}\n\n`);

      unsubscribe = sharedRealtimeBus.subscribeClass(cls.id, (evt) => {
        safeWrite(`event: ${evt.event}\ndata: ${JSON.stringify(evt.payload)}\n\n`);
      });
      keepalive = setInterval(() => {
        safeWrite(": keepalive\n\n");
      }, 20_000);
      keepalive.unref();

      req.on("close", cleanup);
      req.on("error", cleanup);
      res.on("close", cleanup);
      res.on("error", cleanup);
    },
  );
}
