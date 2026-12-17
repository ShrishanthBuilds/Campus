import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AiRouterService } from "./ai-router.js";
import {
  autoArrangeTeacherTimetableWithAi,
  extractTimetableEntriesWithAi,
} from "./timetable-ai.js";

describe("timetable-ai", () => {
  it("extracts timetable entries via AI vision/JSON when AI router succeeds", async () => {
    const fakeAiRouter = {
      async executeTaskCompletion() {
        return {
          text: JSON.stringify({
            entries: [
              {
                day: "mon",
                timeSlot: "9:00 - 10:00",
                subject: "Machine Learning (AI301)",
                room: "Room 301",
                teacherName: "Prof. Rao",
              },
              {
                day: "Tuesday",
                timeSlot: "10:00-11:00",
                subject: "Data Structures",
                room: null,
                teacherName: null,
              },
            ],
          }),
          modelId: "gemini-2.5-flash",
          inputTokens: 100,
          outputTokens: 60,
          providerType: "gemini" as const,
        };
      },
    } as unknown as AiRouterService;

    const result = await extractTimetableEntriesWithAi({
      aiRouter: fakeAiRouter,
      extractedText: "",
      imageBuffer: Buffer.from("fake-png-bytes"),
      mimeType: "image/png",
      filename: "timetable.png",
    });

    assert.equal(result.aiPowered, true);
    assert.equal(result.entries.length, 2);
    assert.equal(result.entries[0]?.day, "Monday");
    assert.equal(result.entries[0]?.timeSlot, "09:00-10:00");
    assert.equal(result.entries[0]?.subject, "Machine Learning (AI301)");
  });

  it("falls back cleanly to deterministic parsing when AI is unavailable", async () => {
    const result = await extractTimetableEntriesWithAi({
      extractedText: "Monday 09:00-10:00 Algorithms, Room 101\nWednesday 11:15-12:15 OS Lab",
      mimeType: "text/plain",
      filename: "schedule.txt",
    });

    assert.equal(result.aiPowered, false);
    assert.equal(result.entries.length, 2);
    assert.equal(result.entries[0]?.day, "Monday");
    assert.equal(result.entries[1]?.day, "Wednesday");
  });

  it("compares all class timetables and avoids overlapping time slots in auto-arrange", async () => {
    const result = await autoArrangeTeacherTimetableWithAi({
      teacherName: "Prof. Ananya Rao",
      classes: [
        {
          classId: "cls-1",
          className: "AIML Sem 3",
          branchCode: "AIML",
          semesterLabel: "Sem 3",
          isTeacherAssigned: true,
          entries: [
            {
              day: "Monday",
              timeSlot: "09:00-10:00",
              subject: "Machine Learning",
              room: "301",
              teacherName: "Ananya Rao",
            },
          ],
        },
        {
          classId: "cls-2",
          className: "CSE Sem 3",
          branchCode: "CSE",
          semesterLabel: "Sem 3",
          isTeacherAssigned: false,
          entries: [
            {
              day: "Monday",
              timeSlot: "09:00-10:00",
              subject: "Machine Learning",
              room: "202",
              teacherName: "Prof. Ananya Rao",
            },
            {
              day: "Tuesday",
              timeSlot: "10:00-11:00",
              subject: "AI Lab",
              room: "Lab 1",
              teacherName: "Ananya Rao",
            },
          ],
        },
      ],
      assignments: [],
    });

    assert.equal(result.entries.length, 2);
    assert.equal(result.conflictedSkipped.length, 1);
    assert.ok(result.matchedClasses.includes("AIML Sem 3"));
    assert.ok(result.matchedClasses.includes("CSE Sem 3"));
  });
});
