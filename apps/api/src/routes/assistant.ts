import { Router } from "express";
import { z } from "zod";
import { assertCanAccess } from "@smartcampus/auth";
import { success } from "@smartcampus/contracts";
import { resolvePrincipal, type PrismaClient } from "@smartcampus/database";
import { requireCsrfForCookieAuth } from "../auth/csrf.js";
import { requireAuth } from "../auth/session-middleware.js";
import { type AuthenticatedRequest } from "../authz/authorize.js";
import { ForbiddenError, NotFoundError } from "../lib/errors.js";
import { validate, validated } from "../lib/validation.js";

export interface AssistantRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
}

const chatSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  fileId: z.string().uuid().optional(),
});

function parseNaturalDate(text: string): Date {
  const lower = text.toLowerCase();
  const now = new Date();

  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})(?:[tT\s](\d{1,2}:\d{2}))?\b/);
  if (isoMatch?.[1]) {
    const timePart = isoMatch[2] ?? "09:00";
    const parsed = new Date(`${isoMatch[1]}T${timePart.padStart(5, "0")}:00`);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const slashMatch = text.match(/\b(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\b/);
  if (slashMatch?.[1] && slashMatch[2]) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]) - 1;
    const yearRaw = slashMatch[3] ? Number(slashMatch[3]) : now.getFullYear();
    const year = yearRaw < 100 ? 2000 + yearRaw : yearRaw;
    const parsed = new Date(year, month, day, 9, 0, 0);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }

  const base = new Date(now);
  if (lower.includes("tomorrow")) {
    base.setDate(base.getDate() + 1);
    base.setHours(9, 0, 0, 0);
    return base;
  }
  if (lower.includes("today") || lower.includes("now")) {
    base.setMinutes(base.getMinutes() + 15);
    return base;
  }

  base.setDate(base.getDate() + 1);
  base.setHours(9, 0, 0, 0);
  return base;
}

function extractTitleFromCommand(message: string): string {
  const cleaned = message
    .replace(
      /^(please\s+)?(set|create|add|schedule)\s+(an?\s+)?(event|reminder)\s*(on|for|about|called|titled|:)?\s*/i,
      "",
    )
    .replace(/^remind\s+me\s+(to|about|on|for)?\s*/i, "")
    .replace(/\b(on|at)\s+\d{4}-\d{2}-\d{2}(\s+\d{1,2}:\d{2})?/i, "")
    .replace(/\b(tomorrow|today|now)\b/gi, "")
    .trim();
  return cleaned.length >= 2 ? cleaned.slice(0, 140) : "Scheduled SmartCampus Item";
}

export function createAssistantRouter(options: AssistantRouterOptions): Router {
  const router = Router();
  const csrf = requireCsrfForCookieAuth(options.webOrigin);

  router.post(
    "/assistant/chat",
    requireAuth(),
    csrf,
    validate({ body: chatSchema }),
    async (req, res) => {
      const userId = (req as AuthenticatedRequest).auth!.userId;
      const { body } = validated<{ body: z.infer<typeof chatSchema> }>(req);
      const principal = await resolvePrincipal(options.prisma, userId);

      const user = await options.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, name: true, publicCode: true },
      });
      if (!user) throw new NotFoundError("User not found");

      const isStaff =
        principal.role === "teacher" || principal.role === "hod" || principal.role === "admin";
      const isApprover = principal.role === "hod" || principal.role === "admin";

      let fileContext: {
        id: string;
        originalFilename: string;
        detectedSubject: string | null;
        detectedModule: string | null;
        aiSummary: string | null;
      } | null = null;

      if (body.fileId) {
        const file = await options.prisma.file.findUnique({
          where: { id: body.fileId },
        });
        if (!file) throw new NotFoundError("Referenced file not found");
        if (
          file.status !== "accepted" &&
          file.uploadedById !== principal.userId &&
          principal.role === "student"
        ) {
          throw new ForbiddenError("You do not have access to this file.");
        }
        assertCanAccess(principal, "notes.read", {
          branchId: file.branchId ?? undefined,
          subjectId: file.subjectId ?? undefined,
          ownerId: file.uploadedById,
        });
        const [subjectRow, branchRow] = await Promise.all([
          file.subjectId
            ? options.prisma.subject.findUnique({
                where: { id: file.subjectId },
                select: { name: true },
              })
            : Promise.resolve(null),
          file.branchId
            ? options.prisma.branch.findUnique({
                where: { id: file.branchId },
                select: { name: true },
              })
            : Promise.resolve(null),
        ]);
        fileContext = {
          id: file.id,
          originalFilename: file.originalName,
          detectedSubject: subjectRow?.name ?? null,
          detectedModule: file.moduleName,
          aiSummary: `Classified as ${file.category ?? "notes"} in ${branchRow?.name ?? "General"}.`,
        };
      }

      const lower = body.message.toLowerCase();
      const wantsSchedule =
        /\b(set|create|add|schedule)\s+(an?\s+)?(event|reminder)\b/i.test(body.message) ||
        /\bremind\s+me\b/i.test(body.message);

      if (wantsSchedule) {
        const when = parseNaturalDate(body.message);
        const title = extractTitleFromCommand(body.message);

        if (isStaff && /\bevent\b/i.test(lower)) {
          let branchId = principal.branchIds[0] ?? null;
          if (!branchId) {
            const firstBranch = await options.prisma.branch.findFirst({ select: { id: true } });
            branchId = firstBranch?.id ?? null;
          }
          if (branchId) {
            const event = await options.prisma.event.create({
              data: {
                title,
                description: `Created via SmartCampus AI Assistant by ${user.name || "Staff"}`,
                type: "academic",
                status: isApprover ? "published" : "pending_approval",
                branchId,
                startsAt: when,
                createdById: user.id,
              },
            });
            res.status(200).json(
              success({
                reply: isApprover
                  ? `Created and published academic event "${event.title}" for ${when.toLocaleString()}.`
                  : `Created academic event "${event.title}" for ${when.toLocaleString()} (pending HOD/admin approval).`,
                role: principal.role,
                actionPerformed: {
                  kind: "event" as const,
                  id: event.id,
                  title: event.title,
                  when: when.toISOString(),
                },
                referencedFiles: fileContext ? [fileContext] : [],
              }),
            );
            return;
          }
        }

        const reminder = await options.prisma.scheduledReminder.create({
          data: {
            createdById: user.id,
            title,
            message: body.message,
            remindAt: when,
          },
        });
        res.status(200).json(
          success({
            reply: `Set a personal reminder "${reminder.title}" for ${when.toLocaleString()}.`,
            role: principal.role,
            actionPerformed: {
              kind: "reminder" as const,
              id: reminder.id,
              title: reminder.title,
              when: when.toISOString(),
            },
            referencedFiles: fileContext ? [fileContext] : [],
          }),
        );
        return;
      }

      const keywords = body.message
        .split(/\s+/)
        .map((w) => w.replace(/[^a-zA-Z0-9]/g, ""))
        .filter((w) => w.length >= 3)
        .slice(0, 5);

      const branchFilter =
        principal.role === "admin"
          ? {}
          : principal.branchIds.length > 0
            ? { branchId: { in: [...principal.branchIds] } }
            : { branchId: "__no_branch_access__" };

      const [matchingFiles, upcomingEvents] = await Promise.all([
        options.prisma.file.findMany({
          where: {
            status: "accepted",
            ...branchFilter,
            ...(keywords.length > 0
              ? {
                  OR: keywords.flatMap((kw) => [
                    { originalName: { contains: kw, mode: "insensitive" as const } },
                    { moduleName: { contains: kw, mode: "insensitive" as const } },
                  ]),
                }
              : {}),
          },
          take: 4,
          orderBy: { createdAt: "desc" },
        }),
        options.prisma.event.findMany({
          where: {
            status: "published",
            startsAt: { gte: new Date() },
            ...branchFilter,
          },
          take: 3,
          orderBy: { startsAt: "asc" },
          select: { id: true, title: true, startsAt: true, type: true },
        }),
      ]);

      const parts: string[] = [];
      if (fileContext) {
        parts.push(
          `Analyzed "${fileContext.originalFilename}"` +
            (fileContext.detectedSubject ? ` (Subject: ${fileContext.detectedSubject}` : "") +
            (fileContext.detectedModule
              ? `, Module: ${fileContext.detectedModule})`
              : fileContext.detectedSubject
                ? ")"
                : "") +
            ".",
        );
        if (fileContext.aiSummary) parts.push(fileContext.aiSummary);
      } else if (matchingFiles.length > 0) {
        parts.push(
          `Found ${matchingFiles.length} matching academic note(s): ` +
            matchingFiles
              .map((f) => `${f.originalName}${f.moduleName ? ` [${f.moduleName}]` : ""}`)
              .join(", ") +
            ".",
        );
      } else {
        parts.push(
          `Hi ${user.name || "there"}! I'm your SmartCampus AI Assistant (${principal.role}). You can upload notes/PDFs here for instant subject & module analysis, ask about your syllabus, or say "Set an event on 2026-12-10 for Internal Exam" / "Remind me tomorrow to revise Module 1".`,
        );
      }

      if (
        upcomingEvents.length > 0 &&
        (lower.includes("event") || lower.includes("exam") || lower.includes("schedule"))
      ) {
        parts.push(
          `Upcoming events: ${upcomingEvents
            .map((e) => `${e.title} (${e.startsAt.toLocaleDateString()})`)
            .join("; ")}.`,
        );
      }

      const referencedFiles = fileContext
        ? [fileContext]
        : matchingFiles.map((f) => ({
            id: f.id,
            originalFilename: f.originalName,
            detectedSubject: null,
            detectedModule: f.moduleName,
            aiSummary: f.category ? `Category: ${f.category}` : null,
          }));

      res.status(200).json(
        success({
          reply: parts.join("\n\n"),
          role: principal.role,
          referencedFiles,
        }),
      );
    },
  );

  return router;
}
