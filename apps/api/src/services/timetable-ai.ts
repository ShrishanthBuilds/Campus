import { wrapUntrustedDocumentData } from "../lib/quotas.js";
import type { AiRouterService } from "./ai-router.js";
import { cleanScheduleTextFragment } from "./timetable-parser.js";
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

function parseClockPart(hourRaw: number, minRaw: number, meridiem?: string): number {
  let hour = hourRaw;
  const med = meridiem?.toLowerCase();
  if (med === "pm" && hour < 12) {
    hour += 12;
  } else if (med === "am" && hour === 12) {
    hour = 0;
  } else if (!med && hour >= 1 && hour <= 6) {
    // Academic class schedules between 1:00 and 6:59 are afternoon PM slots
    hour += 12;
  }
  return hour * 60 + minRaw;
}

function normalizeTimeSlot(raw: string | undefined): string {
  if (!raw) return "09:00-10:00";
  const match =
    /(\d{1,2})[:.](\d{2})\s*(AM|PM)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)?/i.exec(
      raw,
    );
  if (!match) {
    return raw.trim().replace(/\s+/g, "");
  }
  const startMins = parseClockPart(Number(match[1]), Number(match[2]), match[3]);
  let endMins = parseClockPart(Number(match[4]), Number(match[5]), match[6]);
  if (!match[3] && !match[6] && endMins <= startMins && endMins < 12 * 60) {
    endMins += 12 * 60;
  }
  const fmt = (total: number) =>
    `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return `${fmt(startMins)}-${fmt(endMins)}`;
}

function slotMinuteRange(slot: string): [number, number] | null {
  const m = /^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/.exec(slot);
  if (!m) return null;
  return [Number(m[1]) * 60 + Number(m[2]), Number(m[3]) * 60 + Number(m[4])];
}

function timeSlotsOverlap(a: string, b: string): boolean {
  const ra = slotMinuteRange(a);
  const rb = slotMinuteRange(b);
  if (!ra || !rb) return a === b;
  return ra[0] < rb[1] && rb[0] < ra[1];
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

const BREAK_LETTER_RE = /^[a-z]$/i;
const BREAK_WORD_RE = /^(?:tea\s*break|lunch\s*break|recess|break|day\s*\/?\s*time|time|to)$/i;
const TIME_NOISE_RE = /^\d{1,2}[:.]\d{2}\s*(?:AM|PM)?$/i;

function isBreakSlotArtifact(subject: string, timeSlot: string): boolean {
  const clean = subject.trim();
  if (BREAK_WORD_RE.test(clean)) return true;
  if (TIME_NOISE_RE.test(clean)) return true;
  if (BREAK_LETTER_RE.test(clean)) return true;
  const isKnownBreakWindow = timeSlot === "11:00-11:15" || timeSlot === "13:15-14:00";
  return isKnownBreakWindow && clean.length <= 2;
}

function normalizeExtractedEntries(rawItems: readonly unknown[]): ParsedClassTimetableEntry[] {
  const seen = new Set<string>();
  const out: ParsedClassTimetableEntry[] = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const day = normalizeDay(typeof rec["day"] === "string" ? rec["day"] : undefined);
    const rawSubject = typeof rec["subject"] === "string" ? rec["subject"] : "";
    const subject = cleanScheduleTextFragment(rawSubject);
    if (!day || !subject) continue;
    const timeSlot = normalizeTimeSlot(
      typeof rec["timeSlot"] === "string"
        ? rec["timeSlot"]
        : typeof rec["time"] === "string"
          ? rec["time"]
          : undefined,
    );
    if (isBreakSlotArtifact(subject, timeSlot)) continue;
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
  readonly onAiStart?: () => void;
}): Promise<{
  readonly entries: ParsedClassTimetableEntry[];
  readonly aiPowered: boolean;
}> {
  const fallbackEntries = normalizeExtractedEntries(parseClassTimetableText(options.extractedText));
  const isImage = options.mimeType.startsWith("image/");
  const hasExtractedText = options.extractedText.trim().length > 0;
  if (options.aiRouter && (isImage || hasExtractedText)) {
    try {
      const promptParts = [
        `Extract EVERY weekly class period from "${options.filename}".`,
        'Return strict JSON: { "entries": [{ "day": "Monday|Tuesday|Wednesday|Thursday|Friday|Saturday", "timeSlot": "HH:MM-HH:MM" (strict 24h format e.g. "09:00-10:00", "14:00-14:50", "14:00-16:30"), "subject": "Subject", "room": "Room or null", "teacherName": "Faculty name or null" }] }.',
        [
          "Rules:",
          "1. When OCR text contains `[x=start..end%]` column ranges, match each period cell's center/span strictly to the time-slot header column above it (never shift a column right!). Keep every period column (including the first 9:00-10:00 column through the last afternoon column). If an activity/lab spans multiple headers (`11:15-13:15` or `14:00-16:30`), emit that full merged `timeSlot`.",
          "2. Convert afternoon 12h times cleanly to 24h (`12:15 PM`->`12:15`, `1:15 PM`->`13:15`, `2:00 PM`->`14:00`, `2:50 PM`->`14:50`, `3:50 PM`->`15:50`, `4:30 PM`->`16:30`). Strip decorative dashes like `--SPORTS--` -> `SPORTS`.",
          "3. Skip pure break columns (`11:00-11:15` TEA BREAK and `13:15-14:00` LUNCH BREAK) completely and NEVER emit vertically stacked single letters (`T`, `E`, `A`, `B`, `R`, `K`, `L`, `U`, `N`, `C`, `H`).",
          "4. Use `ROOM NO` (e.g. `LH-305`) and the subject/faculty legend (`NAME OF THE STAFF`) to fill `room` and `teacherName` for every matching subject, and separate run-together words cleanly (`CLUB ACTIVITY`, `AICTE ACTIVITY`, `Community Project`).",
        ].join("\n"),
      ];
      if (hasExtractedText) {
        promptParts.push(
          wrapUntrustedDocumentData(options.extractedText.slice(0, 14_000), "schedule"),
        );
      }
      const res = await options.aiRouter.executeTaskCompletion(
        "pdf_understanding",
        {
          systemPrompt:
            'You are SmartCampus AI timetable extractor. Respond with ONLY valid JSON matching { "entries": [...] } and no extra prose or markdown.',
          userPrompt: promptParts.join("\n\n"),
          jsonMode: true,
          maxTokens: 8000,
          temperature: 0.1,
          ...(isImage && options.imageBuffer
            ? {
                imageBase64: options.imageBuffer.toString("base64"),
                imageMimeType: options.mimeType,
              }
            : {}),
        },
        {
          maxAttempts: 2,
          allowTextOnlyFallback: hasExtractedText,
          ...(options.onAiStart ? { onAiStart: () => options.onAiStart?.() } : {}),
        },
      );

      const parsed = parseJsonObjectSafe(res.text);
      const rawEntries = parsed?.["entries"];
      if (Array.isArray(rawEntries)) {
        const normalized = normalizeExtractedEntries(rawEntries);
        if (normalized.length > 0) {
          const isStructuredCoordGrid =
            options.extractedText.includes("[x=") && fallbackEntries.length >= 10;

          if (isStructuredCoordGrid) {
            // Coordinate-tagged RapidOCR grids preserve exact row/column geometry and spans;
            // reconcile AI phrasing/faculty enrichment onto the coordinate grid slots so AI
            // never shifts afternoon/lab columns or creates intra-day overlaps.
            const aiByKey = new Map(normalized.map((e) => [`${e.day}|${e.timeSlot}`, e]));
            const reconciled = fallbackEntries.map((fb) => {
              const aiExact = aiByKey.get(`${fb.day}|${fb.timeSlot}`);
              const aiOverlap =
                aiExact ??
                normalized.find(
                  (e) => e.day === fb.day && timeSlotsOverlap(e.timeSlot, fb.timeSlot),
                );
              let finalSubject = fb.subject;
              if (aiExact) {
                const aiNorm = aiExact.subject.toLowerCase().replace(/[^a-z0-9]/g, "");
                const fbNorm = fb.subject.toLowerCase().replace(/[^a-z0-9]/g, "");
                const isSameSubjectRoot =
                  aiNorm.length >= 2 &&
                  fbNorm.length >= 2 &&
                  (aiNorm.includes(fbNorm) || fbNorm.includes(aiNorm));
                const isTruncatedAi =
                  isSameSubjectRoot && fb.subject.length > aiExact.subject.length;
                if (
                  isSameSubjectRoot &&
                  !isTruncatedAi &&
                  aiExact.subject.length > fb.subject.length
                ) {
                  finalSubject = aiExact.subject;
                }
              }
              return {
                day: fb.day,
                timeSlot: fb.timeSlot,
                subject: finalSubject,
                room: fb.room ?? aiOverlap?.room ?? null,
                teacherName: fb.teacherName ?? aiOverlap?.teacherName ?? null,
              };
            });
            return { entries: reconciled.slice(0, 120), aiPowered: true };
          }

          const fallbackByKey = new Map(fallbackEntries.map((e) => [`${e.day}|${e.timeSlot}`, e]));
          const enriched = normalized.map((item) => {
            const match = fallbackByKey.get(`${item.day}|${item.timeSlot}`);
            if (!match) return item;
            const itemNorm = item.subject.toLowerCase().replace(/[^a-z0-9]/g, "");
            const matchNorm = match.subject.toLowerCase().replace(/[^a-z0-9]/g, "");
            const useFullerSubject =
              itemNorm.length >= 3 &&
              matchNorm.includes(itemNorm) &&
              match.subject.length > item.subject.length;
            return {
              ...item,
              subject: useFullerSubject ? match.subject : item.subject,
              teacherName: item.teacherName ?? match.teacherName,
              room: item.room ?? match.room,
            };
          });
          if (fallbackEntries.length > enriched.length) {
            const existingKeys = new Set(enriched.map((e) => `${e.day}|${e.timeSlot}`));
            for (const fb of fallbackEntries) {
              const fbStart = normalizeTimeSlot(fb.timeSlot);
              const dayHasOverlap = enriched.some(
                (ex) =>
                  ex.day === fb.day &&
                  (ex.timeSlot === fbStart || timeSlotsOverlap(ex.timeSlot, fbStart)),
              );
              if (!existingKeys.has(`${fb.day}|${fb.timeSlot}`) && !dayHasOverlap) {
                enriched.push(fb);
                existingKeys.add(`${fb.day}|${fb.timeSlot}`);
              }
            }
          }
          return { entries: enriched.slice(0, 120), aiPowered: true };
        }
      }
    } catch {
      // Fall back to deterministic coordinate/text parsing below when AI is unavailable
    }
  }

  return { entries: fallbackEntries, aiPowered: false };
}

function normToken(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function subjectMatchesConfigured(
  slotSubject: string,
  configuredSubjects: readonly string[],
): boolean {
  if (configuredSubjects.length === 0) return true;
  const slotNorm = normToken(slotSubject);
  if (!slotNorm) return false;
  const slotWords = slotSubject
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  return configuredSubjects.some((cfg) => {
    const cfgNorm = normToken(cfg);
    if (!cfgNorm) return false;
    if (slotNorm === cfgNorm) return true;
    if (cfgNorm.length >= 2 && (slotNorm.includes(cfgNorm) || cfgNorm.includes(slotNorm))) {
      return true;
    }
    const cfgWords = cfg
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 2);
    return (
      cfgWords.length > 0 &&
      slotWords.some((sw) => cfgWords.some((cw) => sw === cw || sw.includes(cw)))
    );
  });
}

export async function autoArrangeTeacherTimetableWithAi(options: {
  readonly aiRouter?: AiRouterService | undefined;
  readonly teacherName: string;
  readonly teachingSubjects?: readonly string[] | undefined;
  readonly classes: readonly ClassTimetableInput[];
  readonly assignments: readonly TeacherAssignmentSummary[];
  readonly onAiStart?: () => void;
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
  const configuredSubjects = (options.teachingSubjects ?? []).map((s) => s.trim()).filter(Boolean);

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
            "You are SmartCampus AI schedule coordinator. Compare all provided class schedules and build one conflict-free weekly teaching schedule for this teacher. Output strict JSON only.",
          userPrompt: [
            `Teacher: ${options.teacherName}`,
            `Configured subjects taught by this teacher: ${JSON.stringify(configuredSubjects)}`,
            `Assigned subjects/sections: ${JSON.stringify(options.assignments)}`,
            `Existing draft entries: ${JSON.stringify(options.currentDraftEntries ?? [])}`,
            `All selected/joined class schedules to compare:\n${JSON.stringify(compactClasses)}`,
            'Return strict JSON: { "entries": [{ "day": "Monday", "timeSlot": "09:00-10:00", "classId": "...", "classLabel": "...", "subject": "...", "room": null }], "conflictedSkipped": ["..."], "summary": "concise 1-sentence summary" }. Never place two classes in the exact same day and timeSlot. When configured subjects are provided, include ONLY slots whose subject matches the configured subjects.',
          ].join("\n\n"),
          jsonMode: true,
          maxTokens: 2400,
          temperature: 0.1,
        },
        {
          maxAttempts: 2,
          ...(options.onAiStart ? { onAiStart: () => options.onAiStart?.() } : {}),
        },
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
          if (!subjectMatchesConfigured(subject, configuredSubjects)) continue;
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

      const matchesConfiguredSubject =
        configuredSubjects.length > 0 && subjectMatchesConfigured(slot.subject, configuredSubjects);

      if (configuredSubjects.length > 0) {
        if (!matchesConfiguredSubject) {
          continue;
        }
      } else if (!cls.isTeacherAssigned && !matchesTeacherName && !matchesAssignment) {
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
        ? `Compared ${activeClasses.length} class schedules and arranged ${arranged.length} slots across ${classSet.size} classes.`
        : "No matching slots found across uploaded class schedules yet.",
    aiPowered: false,
  };
}
