import type { AiRouterService } from "./ai-router.js";
import {
  parseClassTimetableText,
  type ParsedClassTimetableEntry,
} from "../routes/classes/shared.js";

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export interface TeacherArrangedSlot {
  readonly day: string;
  readonly timeSlot: string;
  readonly classId: string | null;
  readonly classLabel: string;
  readonly subject: string;
  readonly room: string | null;
}

export interface ClassTimetableInput {
  readonly classId: string;
  readonly className: string;
  readonly branchCode: string | null;
  readonly semesterLabel: string | null;
  readonly isTeacherAssigned: boolean;
  readonly entries: readonly ParsedClassTimetableEntry[];
}

export interface TeacherAssignmentSummary {
  readonly sectionId: string;
  readonly classLabel: string;
  readonly subjectName: string;
  readonly subjectCode: string;
}

function normalizeDay(raw: string | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  const num = Number.parseInt(trimmed, 10);
  if (Number.isFinite(num) && num >= 1 && num <= 7) {
    return DAY_NAMES[num - 1] ?? null;
  }
  return DAY_NAMES.find((d) => d.toLowerCase().startsWith(trimmed.slice(0, 3))) ?? null;
}

function normalizeTimeSlot(raw: string | undefined): string {
  if (!raw) return "09:00-10:00";
  const match = /(\d{1,2})[:.](\d{2})\s*[-–to]+\s*(\d{1,2})[:.](\d{2})/i.exec(raw);
  if (!match) {
    return raw.trim().replace(/\s+/g, "");
  }
  const sh = String(Number(match[1])).padStart(2, "0");
  const sm = match[2]!;
  const eh = String(Number(match[3])).padStart(2, "0");
  const em = match[4]!;
  return `${sh}:${sm}-${eh}:${em}`;
}

function parseJsonObjectSafe(rawText: string): Record<string, unknown> | null {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  const slice =
    firstBrace >= 0 && lastBrace > firstBrace ? cleaned.slice(firstBrace, lastBrace + 1) : cleaned;
  try {
    const parsed = JSON.parse(slice) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function normalizeExtractedEntries(rawItems: readonly unknown[]): ParsedClassTimetableEntry[] {
  const seen = new Set<string>();
  const out: ParsedClassTimetableEntry[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = normalizeDay(typeof rec["day"] === "string" ? rec["day"] : undefined);
    const subject = typeof rec["subject"] === "string" ? rec["subject"].trim() : "";
    if (!day || !subject) continue;
    const timeSlot = normalizeTimeSlot(
      typeof rec["timeSlot"] === "string"
        ? rec["timeSlot"]
        : typeof rec["time"] === "string"
          ? rec["time"]
          : undefined,
    );
    const key = `${day}|${timeSlot}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      day,
      timeSlot,
      subject: subject.slice(0, 120),
      room:
        typeof rec["room"] === "string" && rec["room"].trim().length > 0
          ? rec["room"].trim().slice(0, 40)
          : null,
      teacherName:
        typeof rec["teacherName"] === "string" && rec["teacherName"].trim().length > 0
          ? rec["teacherName"].trim().slice(0, 80)
          : typeof rec["teacher"] === "string" && rec["teacher"].trim().length > 0
            ? rec["teacher"].trim().slice(0, 80)
            : null,
    });
  }
  return out.slice(0, 120);
}

export async function extractTimetableEntriesWithAi(options: {
  readonly aiRouter?: AiRouterService | undefined;
  readonly extractedText: string;
  readonly imageBuffer?: Buffer | undefined;
  readonly mimeType: string;
  readonly filename: string;
}): Promise<{
  readonly entries: ParsedClassTimetableEntry[];
  readonly aiPowered: boolean;
}> {
  const isImage = options.mimeType.startsWith("image/");
  if (options.aiRouter && (isImage || options.extractedText.trim().length > 0)) {
    try {
      const promptParts = [
        `Extract the weekly class timetable from "${options.filename}".`,
        'Return strict JSON: { "entries": [{ "day": "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday", "timeSlot": "HH:MM-HH:MM" (24h format e.g. "09:00-10:00"), "subject": "Subject Name", "room": "Room or null", "teacherName": "Teacher name or null" }] }.',
        "Skip break/lunch rows. Include every class period you can identify.",
      ];
      if (options.extractedText.trim().length > 0) {
        promptParts.push(`Document text:\n${options.extractedText.slice(0, 12_000)}`);
      }
      const res = await options.aiRouter.executeTaskCompletion(
        "pdf_understanding",
        {
          systemPrompt:
            'You are SmartCampus AI timetable extractor. Always return valid JSON matching { "entries": [...] }.',
          userPrompt: promptParts.join("\n\n"),
          jsonMode: true,
          maxTokens: 2400,
          temperature: 0.1,
          ...(isImage && options.imageBuffer
            ? {
                imageBase64: options.imageBuffer.toString("base64"),
                imageMimeType: options.mimeType,
              }
            : {}),
        },
        { maxAttempts: 2 },
      );

      const parsed = parseJsonObjectSafe(res.text);
      const rawEntries = parsed?.["entries"];
      if (Array.isArray(rawEntries)) {
        const normalized = normalizeExtractedEntries(rawEntries);
        if (normalized.length > 0) {
          return { entries: normalized, aiPowered: true };
        }
      }
    } catch {
      // Fall back to deterministic text parsing below when AI is unavailable
    }
  }

  const fallbackEntries = normalizeExtractedEntries(parseClassTimetableText(options.extractedText));
  return { entries: fallbackEntries, aiPowered: false };
}

function normToken(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function autoArrangeTeacherTimetableWithAi(options: {
  readonly aiRouter?: AiRouterService | undefined;
  readonly teacherName: string;
  readonly classes: readonly ClassTimetableInput[];
  readonly assignments: readonly TeacherAssignmentSummary[];
  readonly currentDraftEntries?: ReadonlyArray<{
    readonly day: string;
    readonly timeSlot: string;
    readonly classLabel: string;
    readonly subject: string;
    readonly room?: string | undefined;
  }>;
}): Promise<{
  readonly entries: TeacherArrangedSlot[];
  readonly matchedClasses: string[];
  readonly conflictedSkipped: string[];
  readonly summary: string;
  readonly aiPowered: boolean;
}> {
  const activeClasses = options.classes.filter((c) => c.entries.length > 0);
  const teacherNorm = normToken(options.teacherName);

  if (options.aiRouter && activeClasses.length > 0) {
    try {
      const compactClasses = activeClasses.slice(0, 25).map((c) => ({
        classId: c.classId,
        className: c.className,
        isAssigned: c.isTeacherAssigned,
        slots: c.entries.slice(0, 50),
      }));
      const res = await options.aiRouter.executeTaskCompletion(
        "general_assistance",
        {
          systemPrompt:
            "You are SmartCampus AI timetable coordinator. Compare all provided class timetables and build one conflict-free weekly teaching timetable for this teacher. Output strict JSON only.",
          userPrompt: [
            `Teacher: ${options.teacherName}`,
            `Assigned subjects/sections: ${JSON.stringify(options.assignments)}`,
            `Existing draft entries: ${JSON.stringify(options.currentDraftEntries ?? [])}`,
            `All class timetables to compare:\n${JSON.stringify(compactClasses)}`,
            'Return strict JSON: { "entries": [{ "day": "Monday", "timeSlot": "09:00-10:00", "classId": "...", "classLabel": "...", "subject": "...", "room": null }], "conflictedSkipped": ["..."], "summary": "concise 1-sentence summary" }. Never place two classes in the exact same day and timeSlot.',
          ].join("\n\n"),
          jsonMode: true,
          maxTokens: 2400,
          temperature: 0.1,
        },
        { maxAttempts: 2 },
      );

      const parsed = parseJsonObjectSafe(res.text);
      const rawEntries = parsed?.["entries"];
      if (Array.isArray(rawEntries)) {
        const occupied = new Set<string>();
        const arranged: TeacherArrangedSlot[] = [];
        const skipped: string[] = Array.isArray(parsed?.["conflictedSkipped"])
          ? (parsed["conflictedSkipped"] as unknown[]).filter(
              (x): x is string => typeof x === "string",
            )
          : [];
        const classSet = new Set<string>();

        for (const item of rawEntries) {
          if (!item || typeof item !== "object") continue;
          const rec = item as Record<string, unknown>;
          const day = normalizeDay(typeof rec["day"] === "string" ? rec["day"] : undefined);
          const subject = typeof rec["subject"] === "string" ? rec["subject"].trim() : "";
          const classLabel = typeof rec["classLabel"] === "string" ? rec["classLabel"].trim() : "";
          if (!day || !subject || !classLabel) continue;
          const timeSlot = normalizeTimeSlot(
            typeof rec["timeSlot"] === "string" ? rec["timeSlot"] : undefined,
          );
          const slotKey = `${day}|${timeSlot}`;
          if (occupied.has(slotKey)) {
            skipped.push(`${day} ${timeSlot} (${classLabel} · ${subject})`);
            continue;
          }
          occupied.add(slotKey);
          classSet.add(classLabel);
          arranged.push({
            day,
            timeSlot,
            classId: typeof rec["classId"] === "string" ? rec["classId"] : null,
            classLabel: classLabel.slice(0, 120),
            subject: subject.slice(0, 120),
            room:
              typeof rec["room"] === "string" && rec["room"].trim().length > 0
                ? rec["room"].trim().slice(0, 40)
                : null,
          });
        }

        if (arranged.length > 0) {
          const summary =
            typeof parsed?.["summary"] === "string" && parsed["summary"].trim().length > 0
              ? parsed["summary"].trim()
              : `AI arranged ${arranged.length} conflict-free teaching slots across ${classSet.size} classes.`;
          return {
            entries: arranged,
            matchedClasses: [...classSet],
            conflictedSkipped: skipped,
            summary,
            aiPowered: true,
          };
        }
      }
    } catch {
      // Deterministic comparison fallback below
    }
  }

  // Deterministic comparison across all class timetables + drafts
  const occupied = new Set<string>();
  const arranged: TeacherArrangedSlot[] = [];
  const skipped: string[] = [];
  const classSet = new Set<string>();

  const prioritizeClass = (c: ClassTimetableInput): number => (c.isTeacherAssigned ? 0 : 1);
  const orderedClasses = [...activeClasses].sort((a, b) => prioritizeClass(a) - prioritizeClass(b));

  for (const cls of orderedClasses) {
    for (const slot of cls.entries) {
      const day = normalizeDay(slot.day);
      if (!day) continue;
      const timeSlot = normalizeTimeSlot(slot.timeSlot);
      const subjNorm = normToken(slot.subject);
      const slotTeacherNorm = normToken(slot.teacherName ?? "");

      const matchesTeacherName =
        teacherNorm.length >= 3 &&
        slotTeacherNorm.length >= 3 &&
        (slotTeacherNorm.includes(teacherNorm) || teacherNorm.includes(slotTeacherNorm));
      const matchesAssignment = options.assignments.some(
        (a) =>
          subjNorm.includes(normToken(a.subjectName)) ||
          (a.subjectCode && subjNorm.includes(normToken(a.subjectCode))),
      );

      if (!cls.isTeacherAssigned && !matchesTeacherName && !matchesAssignment) {
        continue;
      }

      const key = `${day}|${timeSlot}`;
      if (occupied.has(key)) {
        skipped.push(`${day} ${timeSlot} (${cls.className} · ${slot.subject})`);
        continue;
      }
      occupied.add(key);
      classSet.add(cls.className);
      arranged.push({
        day,
        timeSlot,
        classId: cls.classId,
        classLabel: cls.className,
        subject: slot.subject,
        room: slot.room ?? null,
      });
    }
  }

  for (const draft of options.currentDraftEntries ?? []) {
    const day = normalizeDay(draft.day);
    if (!day) continue;
    const timeSlot = normalizeTimeSlot(draft.timeSlot);
    const key = `${day}|${timeSlot}`;
    if (occupied.has(key)) continue;
    occupied.add(key);
    classSet.add(draft.classLabel);
    arranged.push({
      day,
      timeSlot,
      classId: null,
      classLabel: draft.classLabel,
      subject: draft.subject,
      room: draft.room ?? null,
    });
  }

  return {
    entries: arranged,
    matchedClasses: [...classSet],
    conflictedSkipped: skipped,
    summary:
      arranged.length > 0
        ? `Compared ${activeClasses.length} class timetables and arranged ${arranged.length} slots across ${classSet.size} classes.`
        : "No matching slots found across uploaded class timetables yet.",
    aiPowered: false,
  };
}
