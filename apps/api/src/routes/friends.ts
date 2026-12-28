import { randomBytes } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { success } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import type { AuthenticatedRequest } from "../authz/authorize.js";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthenticatedRequestError,
} from "../lib/errors.js";
import { validate, validated } from "../lib/validation.js";
import type { PushNotificationAdapter } from "../services/notifications.js";

export interface FriendsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
}

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(80),
});

const requestFriendSchema = z.object({
  targetUserId: z.string().uuid(),
});

const decideFriendSchema = z.object({
  decision: z.enum(["accepted", "rejected", "accept", "reject"]),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(300).optional(),
  memberIds: z.array(z.string().uuid()).max(50).default([]),
});

const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  taggedEventId: z.string().uuid().optional(),
  reminderAt: z.string().datetime().optional(),
});

const personalReminderSchema = z.object({
  title: z.string().trim().min(2).max(140),
  message: z.string().trim().max(1000).optional(),
  remindAt: z.string().datetime().optional(),
  scheduledFor: z.string().datetime().optional(),
  studentGroupId: z.string().uuid().optional(),
});

async function ensureUserPublicCode(prisma: PrismaClient, userId: string): Promise<string> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicCode: true },
  });
  if (user?.publicCode) return user.publicCode;

  for (let i = 0; i < 5; i++) {
    const code = `SC-${randomBytes(3).toString("hex").toUpperCase()}`;
    try {
      await prisma.user.update({ where: { id: userId }, data: { publicCode: code } });
      return code;
    } catch {
      // retry on collision
    }
  }
  throw new BadRequestError("Could not allocate user ID");
}

function assertStudentOnly(role: string) {
  if (role !== "student") {
    throw new ForbiddenError("Friends and student study groups are exclusively for students.");
  }
}

export function createFriendsRouter(options: FriendsRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);

  async function attachPrincipal(req: Request, _res: Response, next: NextFunction) {
    const auth = (req as AuthenticatedRequest).auth;
    if (!auth) {
      return next(new UnauthenticatedRequestError());
    }
    try {
      (req as AuthenticatedRequest).principal = await resolvePrincipal(options.prisma, auth.userId);
      next();
    } catch (err) {
      next(err);
    }
  }

  router.get("/friends/me", requireAuth(), attachPrincipal, async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;
    const publicCode = await ensureUserPublicCode(options.prisma, principal.userId);
    res.status(200).json(success({ userId: principal.userId, publicCode, role: principal.role }));
  });

  router.get(
    "/friends/search",
    requireAuth(),
    attachPrincipal,
    validate({ query: searchQuerySchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { query } = validated<{ query: z.infer<typeof searchQuerySchema> }>(req);

      const users = await options.prisma.user.findMany({
        where: {
          id: { not: principal.userId },
          isActive: true,
          role: { name: "student" },
          OR: [
            { publicCode: { contains: query.q, mode: "insensitive" } },
            { name: { contains: query.q, mode: "insensitive" } },
          ],
        },
        select: { id: true, name: true, email: true, publicCode: true, photoUrl: true },
        take: 20,
      });

      res.status(200).json(
        success({
          results: users.map((u) => ({
            id: u.id,
            displayName: u.name,
            email: u.email,
            publicCode: u.publicCode,
            avatarUrl: u.photoUrl,
          })),
        }),
      );
    },
  );

  router.get("/friends", requireAuth(), attachPrincipal, async (req, res) => {
    const principal = (req as AuthenticatedRequest).principal!;
    assertStudentOnly(principal.role);
    const myCode = await ensureUserPublicCode(options.prisma, principal.userId);

    const [meRow, rows, groupsRaw, remindersRaw] = await Promise.all([
      options.prisma.user.findUnique({
        where: { id: principal.userId },
        select: { id: true, name: true, email: true, photoUrl: true },
      }),
      options.prisma.friendship.findMany({
        where: {
          OR: [{ requesterId: principal.userId }, { addresseeId: principal.userId }],
        },
        include: {
          requester: {
            select: { id: true, name: true, email: true, publicCode: true, photoUrl: true },
          },
          addressee: {
            select: { id: true, name: true, email: true, publicCode: true, photoUrl: true },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      options.prisma.studentGroup.findMany({
        where: { members: { some: { userId: principal.userId } } },
        include: {
          members: {
            include: {
              user: {
                select: { id: true, name: true, email: true, publicCode: true, photoUrl: true },
              },
            },
          },
          messages: {
            orderBy: { createdAt: "desc" },
            take: 1,
            include: { sender: { select: { name: true } } },
          },
        },
        orderBy: { updatedAt: "desc" },
      }),
      options.prisma.scheduledReminder.findMany({
        where: { createdById: principal.userId },
        orderBy: { remindAt: "asc" },
        take: 20,
      }),
    ]);

    const toFriendDto = (u: {
      id: string;
      name: string;
      email: string;
      publicCode: string | null;
      photoUrl: string | null;
    }) => ({
      id: u.id,
      displayName: u.name,
      email: u.email,
      publicCode: u.publicCode,
      avatarUrl: u.photoUrl,
    });

    const friends = rows
      .filter((r) => r.status === "accepted")
      .map((r) => toFriendDto(r.requesterId === principal.userId ? r.addressee : r.requester));

    const incomingRequests = rows
      .filter((r) => r.status === "pending" && r.addresseeId === principal.userId)
      .map((r) => ({
        id: r.id,
        from: toFriendDto(r.requester),
        createdAt: r.createdAt.toISOString(),
      }));

    const outgoingRequests = rows
      .filter((r) => r.status === "pending" && r.requesterId === principal.userId)
      .map((r) => ({
        id: r.id,
        to: toFriendDto(r.addressee),
        createdAt: r.createdAt.toISOString(),
      }));

    const groups = groupsRaw.map((g) => ({
      id: g.id,
      name: g.name,
      description: null,
      createdById: g.creatorId,
      memberCount: g.members.length,
      members: g.members.map((m) => toFriendDto(m.user)),
      lastMessage: g.messages[0]
        ? {
            body: g.messages[0].body,
            createdAt: g.messages[0].createdAt.toISOString(),
            senderName: g.messages[0].sender.name,
          }
        : null,
    }));

    const reminders = remindersRaw.map((r) => ({
      id: r.id,
      title: r.title,
      message: r.message,
      scheduledFor: r.remindAt.toISOString(),
      scope: r.studentGroupId ? "group" : "personal",
    }));

    res.status(200).json(
      success({
        me: {
          id: principal.userId,
          displayName: meRow?.name ?? null,
          email: meRow?.email ?? "",
          publicCode: myCode,
          avatarUrl: meRow?.photoUrl ?? null,
          role: principal.role,
        },
        friends,
        incomingRequests,
        outgoingRequests,
        groups,
        reminders,
      }),
    );
  });

  router.post(
    "/friends/requests",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: requestFriendSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { body } = validated<{ body: z.infer<typeof requestFriendSchema> }>(req);
      if (body.targetUserId === principal.userId) {
        throw new BadRequestError("You cannot send a friend request to yourself.");
      }

      const target = await options.prisma.user.findUnique({
        where: { id: body.targetUserId },
        include: { role: true },
      });
      if (!target || target.role.name !== "student") {
        throw new BadRequestError("Friend requests can only be sent to students.");
      }

      const existing = await options.prisma.friendship.findFirst({
        where: {
          OR: [
            { requesterId: principal.userId, addresseeId: body.targetUserId },
            { requesterId: body.targetUserId, addresseeId: principal.userId },
          ],
        },
      });
      if (existing) {
        res.status(200).json(success({ id: existing.id, status: existing.status }));
        return;
      }

      const created = await options.prisma.friendship.create({
        data: {
          requesterId: principal.userId,
          addresseeId: body.targetUserId,
          status: "pending",
        },
      });
      res.status(201).json(success({ id: created.id, status: created.status }));
    },
  );

  router.post(
    "/friends/requests/:id/decide",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ params: z.object({ id: z.string().uuid() }), body: decideFriendSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { params, body } = validated<{
        params: { id: string };
        body: z.infer<typeof decideFriendSchema>;
      }>(req);

      const row = await options.prisma.friendship.findUnique({ where: { id: params.id } });
      if (!row || row.addresseeId !== principal.userId) {
        throw new NotFoundError("Friend request not found");
      }

      const nextStatus =
        body.decision === "accept" || body.decision === "accepted" ? "accepted" : "rejected";
      await options.prisma.friendship.update({
        where: { id: row.id },
        data: { status: nextStatus },
      });
      res.status(200).json(success({ id: row.id, status: nextStatus }));
    },
  );

  router.post(
    "/friends/groups",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: createGroupSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { body } = validated<{ body: z.infer<typeof createGroupSchema> }>(req);

      const uniqueMembers = [...new Set(body.memberIds.filter((id) => id !== principal.userId))];
      if (uniqueMembers.length > 0) {
        const acceptedFriendships = await options.prisma.friendship.findMany({
          where: {
            status: "accepted",
            OR: [
              { requesterId: principal.userId, addresseeId: { in: uniqueMembers } },
              { addresseeId: principal.userId, requesterId: { in: uniqueMembers } },
            ],
          },
          select: { requesterId: true, addresseeId: true },
        });
        const acceptedFriendIds = new Set(
          acceptedFriendships.map((f) =>
            f.requesterId === principal.userId ? f.addresseeId : f.requesterId,
          ),
        );
        if (uniqueMembers.some((id) => !acceptedFriendIds.has(id))) {
          throw new ForbiddenError("You can only add accepted friends to a study group.");
        }
      }
      const created = await options.prisma.$transaction(async (tx) => {
        const g = await tx.studentGroup.create({
          data: { name: body.name, creatorId: principal.userId },
        });
        await tx.studentGroupMember.createMany({
          data: [
            { groupId: g.id, userId: principal.userId, role: "owner" },
            ...uniqueMembers.map((id) => ({ groupId: g.id, userId: id, role: "member" })),
          ],
        });
        return g;
      });
      res.status(201).json(success({ id: created.id, name: created.name }));
    },
  );

  router.get(
    "/friends/groups/:groupId/messages",
    requireAuth(),
    attachPrincipal,
    validate({ params: z.object({ groupId: z.string().uuid() }) }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { params } = validated<{ params: { groupId: string } }>(req);

      const member = await options.prisma.studentGroupMember.findUnique({
        where: { groupId_userId: { groupId: params.groupId, userId: principal.userId } },
      });
      if (!member) throw new ForbiddenError("You are not a member of this study group.");

      const messages = await options.prisma.studentGroupMessage.findMany({
        where: { groupId: params.groupId },
        orderBy: { createdAt: "asc" },
        take: 100,
        include: {
          sender: { select: { id: true, name: true, publicCode: true } },
        },
      });
      res.status(200).json(
        success({
          messages: messages.map((m) => ({
            id: m.id,
            body: m.body,
            taggedEventId: m.taggedEventId,
            reminderAt: null,
            createdAt: m.createdAt.toISOString(),
            sender: {
              id: m.sender.id,
              displayName: m.sender.name,
              publicCode: m.sender.publicCode,
            },
          })),
        }),
      );
    },
  );

  router.post(
    "/friends/groups/:groupId/messages",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({
      params: z.object({ groupId: z.string().uuid() }),
      body: sendMessageSchema,
    }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { params, body } = validated<{
        params: { groupId: string };
        body: z.infer<typeof sendMessageSchema>;
      }>(req);

      const member = await options.prisma.studentGroupMember.findUnique({
        where: { groupId_userId: { groupId: params.groupId, userId: principal.userId } },
      });
      if (!member) throw new ForbiddenError("You are not a member of this study group.");

      const msg = await options.prisma.studentGroupMessage.create({
        data: {
          groupId: params.groupId,
          senderId: principal.userId,
          body: body.body,
          taggedEventId: body.taggedEventId ?? null,
        },
      });
      res.status(201).json(success({ id: msg.id }));
    },
  );

  router.post(
    "/friends/reminders",
    requireAuth(),
    attachPrincipal,
    csrf,
    validate({ body: personalReminderSchema }),
    async (req, res) => {
      const principal = (req as AuthenticatedRequest).principal!;
      assertStudentOnly(principal.role);
      const { body } = validated<{ body: z.infer<typeof personalReminderSchema> }>(req);
      if (body.studentGroupId) {
        const groupMember = await options.prisma.studentGroupMember.findUnique({
          where: {
            groupId_userId: { groupId: body.studentGroupId, userId: principal.userId },
          },
        });
        if (!groupMember) {
          throw new ForbiddenError("You are not a member of this study group.");
        }
      }
      const rawDate = body.scheduledFor ?? body.remindAt;
      const remindAt = rawDate ? new Date(rawDate) : new Date();
      if (Number.isNaN(remindAt.getTime())) {
        throw new BadRequestError("Invalid reminder time");
      }

      const reminder = await options.prisma.scheduledReminder.create({
        data: {
          createdById: principal.userId,
          studentGroupId: body.studentGroupId ?? null,
          title: body.title,
          message: body.message ?? body.title,
          remindAt,
        },
      });

      res.status(201).json(
        success({
          id: reminder.id,
          title: reminder.title,
          scheduledFor: reminder.remindAt.toISOString(),
        }),
      );
    },
  );

  return router;
}
