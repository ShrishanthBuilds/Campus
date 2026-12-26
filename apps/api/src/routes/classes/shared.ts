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
import { parseStructuredTimetableText } from "../../services/timetable-parser.js";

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

export function parseClassTimetableText(text: string): ParsedClassTimetableEntry[] {
  return parseStructuredTimetableText(text);
}

export const timetableUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024 },
});

export function isSafeImageUrl(value: string): boolean {
  if (value.startsWith("/")) return true;
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value)) {
    return true;
  }
  try {
    const proto = new URL(value).protocol;
    return proto === "https:" || proto === "http:";
  } catch {
    return false;
  }
}

export function isSafeAttachmentUrl(value: string): boolean {
  if (value.startsWith("/")) return true;
  if (
    /^data:(?:image\/(?:png|jpeg|jpg|webp|gif)|application\/pdf);base64,[A-Za-z0-9+/=]+$/i.test(
      value,
    )
  ) {
    return true;
  }
  try {
    const proto = new URL(value).protocol;
    return proto === "https:" || proto === "http:";
  } catch {
    return false;
  }
}

export const createClassSchema = z.object({
  name: z.string().trim().min(2).max(120),
  collegeId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(99).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: z
    .string()
    .trim()
    .max(1_500_000)
    .refine(isSafeImageUrl, "Logo URL must be an http(s) URL, relative path, or raster image data URL.")
    .nullable()
    .optional(),
  whoCanSendMessages: z.enum(WHO_CAN_SEND_MESSAGES).optional(),
  whoCanEditInfo: z.enum(WHO_CAN_EDIT_INFO).optional(),
  whoCanPostResources: z.enum(WHO_CAN_POST_RESOURCES).optional(),
});

export const updateClassSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  scope: z.enum(["personal", "class"]).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  logoUrl: z
    .string()
    .trim()
    .max(1_500_000)
    .refine(isSafeImageUrl, "Logo URL must be an http(s) URL, relative path, or raster image data URL.")
    .nullable()
    .optional(),
  branchId: z.string().uuid().nullable().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  semesterNumber: z.coerce.number().int().min(1).max(99).nullable().optional(),
  whoCanSendMessages: z.enum(WHO_CAN_SEND_MESSAGES).optional(),
  whoCanEditInfo: z.enum(WHO_CAN_EDIT_INFO).optional(),
  whoCanPostResources: z.enum(WHO_CAN_POST_RESOURCES).optional(),
});

export const updateTimetableEntriesSchema = z.object({
  sourceName: z.string().trim().max(180).nullable().optional(),
  timings: z
    .array(
      z.object({
        id: z.string().trim().min(1).max(40),
        isBreak: z.boolean().optional(),
        replacedDefaultId: z.string().trim().max(40).optional(),
      }),
    )
    .max(40)
    .optional(),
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
  scheduledFor: z.string().trim().max(64).optional(),
  remindAt: z.string().trim().max(64).optional(),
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
