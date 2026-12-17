import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { z } from "zod";
import {
  WHO_CAN_EDIT_INFO,
  WHO_CAN_POST_RESOURCES,
  WHO_CAN_SEND_MESSAGES,
} from "@smartcampus/contracts";
import type { PrismaClient } from "@smartcampus/database";
import type { requireCsrfForCookieAuth } from "../../auth/csrf.js";
import type { AiRouterService } from "../../services/ai-router.js";
import type { PushNotificationAdapter } from "../../services/notifications.js";

export interface ClassesRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly aiServiceUrl?: string;
  readonly aiRouter?: AiRouterService;
}

export interface ParsedClassTimetableEntry {
  day: string;
  timeSlot: string;
  subject: string;
  room: string | null;
  teacherName: string | null;
}

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export function parseClassTimetableText(text: string): ParsedClassTimetableEntry[] {
  const entries: ParsedClassTimetableEntry[] = [];
  const normalized = text.replace(/\[x=[\d.]+%\]\s*/gi, "").replace(/\r/g, "\n");
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 3);

  const dayRegex =
    /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
  const timeRegex =
    /(\d{1,2}[:.]\d{2}\s*(?:AM|PM)?(?:\s*[-–to]+\s*\d{1,2}[:.]\d{2}\s*(?:AM|PM)?)?)/i;

  for (const line of lines) {
    const dayMatch = line.match(dayRegex);
    const timeMatch = line.match(timeRegex);
    if (!dayMatch && !timeMatch) continue;

    const rawDay = dayMatch?.[1]?.toLowerCase() ?? "mon";
    const fullDay =
      DAY_NAMES.find((d) => d.toLowerCase().startsWith(rawDay.slice(0, 3))) ?? "Monday";
    const timeSlot = timeMatch?.[1]?.trim() ?? "09:00 - 10:00";

    const remainder = line
      .replace(dayRegex, "")
      .replace(timeRegex, "")
      .replace(/^[\s|,:;-]+|[\s|,:;-]+$/g, "")
      .trim();

    if (!remainder) continue;

    const parts = remainder
      .split(/\s*[|,-]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    const subject = parts[0] ?? remainder;
    const room = parts.find((p) => /^(?:room|lt|lh|lab|r)[-:\s]*\w+|\d{3}$/i.test(p)) ?? null;
    const teacherName = parts.find((p) => p !== subject && p !== room && p.length > 2) ?? null;

    entries.push({
      day: fullDay,
      timeSlot,
      subject: subject.slice(0, 120),
      room: room ? room.slice(0, 40) : null,
      teacherName: teacherName ? teacherName.slice(0, 80) : null,
    });
  }

  return entries.slice(0, 120);
}

export const timetableUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

export const createClassSchema = z.object({
  name: z.string().trim().min(2).max(120),
  collegeId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(99).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: z.string().trim().max(1_500_000).nullable().optional(),
  whoCanSendMessages: z.enum(WHO_CAN_SEND_MESSAGES).optional(),
  whoCanEditInfo: z.enum(WHO_CAN_EDIT_INFO).optional(),
  whoCanPostResources: z.enum(WHO_CAN_POST_RESOURCES).optional(),
});

export const updateClassSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: z.string().trim().max(1_500_000).nullable().optional(),
  branchId: z.string().uuid().nullable().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(99).nullable().optional(),
  whoCanSendMessages: z.enum(WHO_CAN_SEND_MESSAGES).optional(),
  whoCanEditInfo: z.enum(WHO_CAN_EDIT_INFO).optional(),
  whoCanPostResources: z.enum(WHO_CAN_POST_RESOURCES).optional(),
});

export const updateTimetableEntriesSchema = z.object({
  sourceName: z.string().trim().max(180).nullable().optional(),
  entries: z
    .array(
      z.object({
        day: z.string().trim().min(1).max(32),
        timeSlot: z.string().trim().min(1).max(40),
        subject: z.string().trim().min(1).max(120),
        room: z.string().trim().max(40).nullable().optional(),
        teacherName: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .max(120),
});

export const reminderSchema = z.object({
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().max(1000).optional(),
  scheduledFor: z.string().trim().optional(),
  remindAt: z.string().trim().optional(),
});

export const classParamSchema = z.object({ classId: z.string().uuid() });
export const memberParamSchema = z.object({
  classId: z.string().uuid(),
  memberId: z.string().uuid(),
});
export const inviteParamSchema = z.object({ inviteCode: z.string().trim().min(4).max(64) });

export function generateStudentInviteCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

export function generateTeacherInviteCode(): string {
  return `TCH-${randomBytes(4).toString("hex").toUpperCase()}`;
}

export function isClassTeacher(
  cls: { teacherId: string | null; teachers?: ReadonlyArray<{ teacherId: string }> },
  userId: string,
): boolean {
  if (cls.teacherId === userId) return true;
  return cls.teachers?.some((t) => t.teacherId === userId) ?? false;
}

export interface ClassesRouteContext {
  readonly options: ClassesRouterOptions;
  readonly csrf: ReturnType<typeof requireCsrfForCookieAuth>;
  readonly attachPrincipal: (req: Request, res: Response, next: NextFunction) => void;
}
