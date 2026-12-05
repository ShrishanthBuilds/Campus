import { randomBytes } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import multer from "multer";
import { z } from "zod";
import type { PrismaClient } from "@smartcampus/database";
import type { requireCsrfForCookieAuth } from "../../auth/csrf.js";
import type { PushNotificationAdapter } from "../../services/notifications.js";

export interface AssociationsRouterOptions {
  readonly prisma: PrismaClient;
  readonly webOrigin: string;
  readonly pushAdapter?: PushNotificationAdapter;
  readonly aiServiceUrl?: string;
}

export const timetableUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

interface ClassTimetableRow {
  readonly dayLabel: string;
  readonly timeSlot: string;
  readonly subjectLabel: string;
}

export function parseClassTimetableText(rawText: string): ClassTimetableRow[] {
  const dayNames: Record<string, string> = {
    mon: "Monday",
    monday: "Monday",
    tue: "Tuesday",
    tuesday: "Tuesday",
    wed: "Wednesday",
    wednesday: "Wednesday",
    thu: "Thursday",
    thursday: "Thursday",
    fri: "Friday",
    friday: "Friday",
    sat: "Saturday",
    saturday: "Saturday",
    sun: "Sunday",
    sunday: "Sunday",
    "1": "Monday",
    "2": "Tuesday",
    "3": "Wednesday",
    "4": "Thursday",
    "5": "Friday",
    "6": "Saturday",
    "7": "Sunday",
  };
  const rows: ClassTimetableRow[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.length < 3) continue;
    const match =
      /^(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?|[1-7])[\s,|:-]+(\d{1,2}:\d{2}\s*[-–]\s*\d{1,2}:\d{2})[\s,|:-]+(.+)$/i.exec(
        line,
      );
    if (match) {
      rows.push({
        dayLabel: dayNames[match[1]!.toLowerCase()] ?? match[1]!,
        timeSlot: match[2]!.replace(/\s+/g, ""),
        subjectLabel: match[3]!.trim().slice(0, 140),
      });
      continue;
    }
    const timeMatch = /(\d{1,2}:\d{2}\s*(?:am|pm)?\s*[-–to]+\s*\d{1,2}:\d{2}\s*(?:am|pm)?)/i.exec(
      line,
    );
    if (timeMatch) {
      rows.push({
        dayLabel: "Schedule",
        timeSlot: timeMatch[1]!.trim(),
        subjectLabel:
          line
            .replace(timeMatch[0], "")
            .replace(/^[\s,|:-]+|[\s,|:-]+$/g, "")
            .slice(0, 140) || line.slice(0, 140),
      });
    } else if (rows.length < 40) {
      rows.push({
        dayLabel: "Note",
        timeSlot: "—",
        subjectLabel: line.slice(0, 140),
      });
    }
  }
  return rows.slice(0, 60);
}

export const createAssociationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  collegeId: z.string().uuid(),
  classCount: z.coerce.number().int().min(1).max(40),
  classNames: z.array(z.string().trim().max(80)).optional(),
  branchId: z.string().uuid().optional(),
  semesterId: z.string().uuid().optional(),
});

export const updateAssociationSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

export const updateClassSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  branchId: z.string().uuid().nullable().optional(),
  semesterId: z.string().uuid().nullable().optional(),
  teacherId: z.string().uuid().nullable().optional(),
  classTeacherId: z.string().uuid().nullable().optional(),
});

export const reminderSchema = z.object({
  title: z.string().trim().min(2).max(140),
  message: z.string().trim().max(1000).optional(),
  remindAt: z.string().datetime().optional(),
  scheduledFor: z.string().datetime().optional(),
});

export const idParamSchema = z.object({ id: z.string().uuid() });
export const classParamSchema = z.object({ classId: z.string().uuid() });
export const memberParamSchema = z.object({
  classId: z.string().uuid(),
  memberId: z.string().uuid(),
});
export const inviteParamSchema = z.object({ inviteCode: z.string().trim().min(4).max(32) });

export function generateInviteCode(): string {
  return randomBytes(4).toString("hex").toUpperCase();
}

export interface AssociationsRouteContext {
  readonly options: AssociationsRouterOptions;
  readonly csrf: ReturnType<typeof requireCsrfForCookieAuth>;
  readonly attachPrincipal: (req: Request, res: Response, next: NextFunction) => void;
}
