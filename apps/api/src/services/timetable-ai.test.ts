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

  it("enables text-only OCR fallback, fires onAiStart, and normalizes 12h afternoon ranges", async () => {
    let capturedAllowTextOnly = false;
    let aiStartedCount = 0;
    const fakeAiRouter = {
      async executeTaskCompletion(
        _taskType: unknown,
        _req: unknown,
        opts?: { allowTextOnlyFallback?: boolean; onAiStart?: () => void },
      ) {
        capturedAllowTextOnly = Boolean(opts?.allowTextOnlyFallback);
        opts?.onAiStart?.();
        return {
          text: JSON.stringify({
            entries: [
              { day: "MON", timeSlot: "12:15 PM TO 1:15 PM", subject: "OS", room: "LH-305" },
              { day: "TUE", timeSlot: "11:00-11:15", subject: "E" },
              { day: "WED", timeSlot: "13:15-14:00", subject: "L" },
              {
                day: "Monday",
                timeSlot: "2:00 PM TO 4.30 PM",
                subject: "DSA(B1)/AEC(B2)",
                room: "LH-305",
              },
              { day: "Thursday", timeSlot: "2:50 - 3:50", subject: "Placement Activity" },
            ],
          }),
          modelId: "openai/gpt-oss-120b",
          inputTokens: 120,
          outputTokens: 80,
          providerType: "groq" as const,
        };
      },
    } as unknown as AiRouterService;

    const result = await extractTimetableEntriesWithAi({
      aiRouter: fakeAiRouter,
      extractedText: "CLASS: III SEM ROOM NO: LH-305\nMON | OS | DSA(B1)/AEC(B2)",
      imageBuffer: Buffer.from("fake-image"),
      mimeType: "image/png",
      filename: "timetable.png",
      onAiStart: () => {
        aiStartedCount += 1;
      },
    });

    assert.equal(capturedAllowTextOnly, true);
    assert.equal(aiStartedCount, 1);
    assert.equal(result.aiPowered, true);
    assert.equal(result.entries[0]?.timeSlot, "12:15-13:15");
    assert.equal(result.entries[1]?.timeSlot, "14:00-16:30");
    assert.equal(result.entries[2]?.timeSlot, "14:50-15:50");
  });

  it("does not fire onAiStart when no AI router is configured", async () => {
    let aiStartedCount = 0;
    const result = await extractTimetableEntriesWithAi({
      extractedText: "Monday 09:00-10:00 Mathematics",
      mimeType: "text/plain",
      filename: "schedule.txt",
      onAiStart: () => {
        aiStartedCount += 1;
      },
    });

    assert.equal(aiStartedCount, 0);
    assert.equal(result.aiPowered, false);
    assert.equal(result.entries.length, 1);
  });

  it("extracts every Mon-Sat period, merged afternoon span, room, and faculty name from RapidOCR coordinate text", async () => {
    const ocrGrid = [
      "[x=13..22%] CLASS:IIISEM | [x=66..77%] ROOMNO:LH-305",
      "[x=18..23%] 9:00AM | [x=24..30%] 10:00AM | [x=31..34%] 11:00 | [x=35..41%] 11:15AM | [x=43..48%] 12:15PM | [x=51..54%] 1:15 | [x=57..61%] 2:00PM | [x=65..69%] 2:50PM | [x=72..77%] 3.50PM",
      "[x=13..16%] DAY/ | [x=19..21%] To | [x=26..28%] To | [x=32..34%] To | [x=37..39%] To | [x=45..47%] To | [x=51..53%] To | [x=58..60%] TO | [x=66..68%] TO | [x=74..76%] TO",
      "[x=13..16%] TIME | [x=18..23%] 10:00AM | [x=25..30%] 11:00AM | [x=31..35%] 11:15 | [x=36..41%] 12:15PM | [x=44..48%] 1:15PM | [x=51..54%] 2:00 | [x=57..61%] 2:50PM | [x=65..69%] 3:50PM | [x=72..77%] 4.30PM",
      "[x=13..16%] MON | [x=19..21%] M3 | [x=25..29%] DD&CO | [x=36..40%] JAVA | [x=45..47%] OS | [x=59..73%] -DSA(B1)/AEC(B2)-",
      "[x=13..16%] TUE | [x=19..21%] OS | [x=25..29%] JAVA | [x=32..33%] E | [x=37..39%] M3 | [x=43..48%] DD&CO | [x=52..53%] N | [x=58..72%] --AEC(B1)/JAVA(B2)--",
      "[x=42..50%] --Community | [x=52..53%] H",
      "[x=12..16%] WED | [x=18..23%] DD&CO | [x=26..28%] DSA | [x=32..33%] B | [x=37..39%] M3 | [x=43..49%] Project.--- | [x=58..73%] --DSA(B2)/JAVA(B1)-",
      "[x=13..16%] THU | [x=19..21%] M3 | [x=24..29%] DD&CO | [x=32..33%] E | [x=36..40%] JAVA | [x=44..47%] DSA | [x=52..53%] R | [x=56..62%] LIBRARY | [x=67..75%] PLACEMENT",
      "[x=32..33%] A | [x=52..53%] E | [x=68..74%] ACTIVITY",
      "[x=32..33%] K | [x=42..50%] --Community | [x=52..53%] A",
      "[x=13..15%] FRI | [x=18..22%] JAVA | [x=26..28%] DSA | [x=37..39%] OS | [x=43..49%] Project--- | [x=52..53%] K | [x=55..62%] MENTORING | [x=64..77%] --CLUBACTIVITY-.",
      "[x=13..16%] SAT | [x=19..21%] M3 | [x=24..29%] DD&CO | [x=38..47%] ..-SPORTS-.... | [x=60..74%] ---AICTEACTIVITY-",
      "[x=17..23%] (Tutorial) | [x=24..30%] (Tutorial)",
      "[x=11..16%] COURE | [x=19..25%] COURSE | [x=27..49%] NAMEOFTHESUBJECT(L-T-P-S) | [x=51..65%] NAMEOFTHESTAFF",
      "[x=12..16%] ASC | [x=19..24%] 1BCS301 | [x=27..48%] Probability,Distributions andStatistics | [x=51..63%] Prof.Sindhu.N",
      "[x=12..16%] IPCC | [x=19..24%] 1BCS302 | [x=26..49%] Object OrientedProgrammingwithJava | [x=51..59%] Prof.G Amala",
      "[x=12..15%] PCC | [x=19..24%] 1BCS303 | [x=26..43%] DigitalDesign and Computer Organization | [x=51..64%] Prof.K Priyanka Pavani",
      "[x=12..15%] PCC | [x=19..24%] 1BCS304 | [x=26..42%] Operating Systems | [x=51..59%] Prof.Sindhu K",
      "[x=12..15%] PCC | [x=19..24%] 1BCS305 | [x=26..44%] Data Structures and Applications | [x=51..62%] Prof.Shantarani S B",
    ].join("\n");

    const result = await extractTimetableEntriesWithAi({
      extractedText: ocrGrid,
      mimeType: "image/jpeg",
      filename: "timetable.jpg",
    });

    assert.equal(result.aiPowered, false);
    assert.equal(result.entries.length, 31);
    assert.equal(
      result.entries.find((e) => e.day === "Monday" && e.timeSlot === "09:00-10:00")?.subject,
      "M3",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Monday" && e.timeSlot === "10:00-11:00")?.subject,
      "DD&CO",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Monday" && e.timeSlot === "11:15-12:15")?.teacherName,
      "Prof. G Amala",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Monday" && e.timeSlot === "12:15-13:15")?.room,
      "LH-305",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Monday" && e.timeSlot === "14:00-16:30")?.subject,
      "DSA(B1) / AEC(B2)",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Wednesday" && e.timeSlot === "12:15-13:15")?.subject,
      "Community Project",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Thursday" && e.timeSlot === "14:50-16:30")?.subject,
      "Placement Activity",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Friday" && e.timeSlot === "14:50-16:30")?.subject,
      "Club Activity",
    );
    assert.equal(
      result.entries.find((e) => e.day === "Saturday" && e.timeSlot === "11:15-13:15")?.subject,
      "Sports",
    );
  });

  it("filters auto-arrange strictly to configured teachingSubjects across classes", async () => {
    const result = await autoArrangeTeacherTimetableWithAi({
      teacherName: "Prof. Sindhu",
      teachingSubjects: ["OS"],
      classes: [
        {
          classId: "cls-1",
          className: "III SEM A",
          branchCode: "CSE",
          semesterLabel: "Sem 3",
          isTeacherAssigned: true,
          entries: [
            {
              day: "Monday",
              timeSlot: "09:00-10:00",
              subject: "M3",
              room: "LH-305",
              teacherName: null,
            },
            {
              day: "Monday",
              timeSlot: "12:15-13:15",
              subject: "OS",
              room: "LH-305",
              teacherName: null,
            },
          ],
        },
      ],
      assignments: [],
    });

    assert.equal(result.entries.length, 1);
    assert.equal(result.entries[0]?.subject, "OS");
  });
});
