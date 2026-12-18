import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  arrangeStudentSchedule,
  computeCanonicalPlanHash,
  sweepLineConflicts,
} from "./student-schedule-engine.js";

describe("student-schedule-engine", () => {
  it("prompts for batch input when slash-split batch labs exist without preference", () => {
    const result = arrangeStudentSchedule({
      classes: [
        {
          classId: "cls-1",
          className: "III SEM A",
          entries: [
            {
              day: "Monday",
              timeSlot: "09:00-10:00",
              subject: "M3",
              room: "LH-305",
              teacherName: "Prof. Sindhu",
            },
            {
              day: "Monday",
              timeSlot: "14:00-16:30",
              subject: "DSA(B1) / AEC(B2)",
              room: "Lab 1",
              teacherName: null,
            },
          ],
        },
      ],
      classPrefs: [],
      includeStudyBlocks: false,
    });

    assert.equal(result.needsInput.length, 1);
    assert.equal(result.needsInput[0]?.classId, "cls-1");
    assert.deepEqual(result.needsInput[0]?.options, ["B1", "B2"]);
    assert.equal(result.entries.length, 2);
  });

  it("filters to chosen student batch, weaves EDF study blocks, and detects cross-class hard conflicts", () => {
    const result = arrangeStudentSchedule({
      now: new Date("2026-12-18T08:00:00.000Z"),
      classes: [
        {
          classId: "cls-1",
          className: "III SEM A",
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
              timeSlot: "14:00-16:30",
              subject: "DSA(B1) / AEC(B2)",
              room: "Lab 1",
              teacherName: null,
            },
          ],
        },
        {
          classId: "cls-2",
          className: "AI Club",
          entries: [
            {
              day: "Monday",
              timeSlot: "09:30-10:30",
              subject: "AI Seminar",
              room: "Hall B",
              teacherName: null,
            },
          ],
        },
      ],
      classPrefs: [{ classId: "cls-1", batch: "B2", electiveIds: [] }],
      includeStudyBlocks: true,
      tasks: [
        {
          id: "a1",
          title: "OS Lab Record",
          subject: "OS",
          kind: "assignment",
          dueAtIso: "2026-12-20T12:00:00.000Z",
        },
      ],
    });

    assert.equal(result.needsInput.length, 0);
    assert.ok(result.entries.some((e) => e.subject === "AEC(B2)" && e.batch === "B2"));
    assert.equal(
      result.entries.some((e) => e.subject === "DSA(B1)"),
      false,
    );
    assert.equal(result.hardConflicts.length, 1);
    assert.ok(result.entries.some((e) => e.kind === "study" && e.generated));
    assert.equal(result.planHash, computeCanonicalPlanHash(result.entries));
  });

  it("runs sweepLineConflicts accurately in chronological interval order", () => {
    const pairs = sweepLineConflicts([
      {
        id: "1",
        classId: "c1",
        className: "A",
        subject: "OS",
        batch: null,
        kind: "lecture",
        day: "Tuesday",
        timeSlot: "09:00-10:00",
        startMin: 540,
        endMin: 600,
        room: null,
        teacherName: null,
        choiceGroup: null,
      },
      {
        id: "2",
        classId: "c2",
        className: "B",
        subject: "DBMS",
        batch: null,
        kind: "lecture",
        day: "Tuesday",
        timeSlot: "09:45-10:45",
        startMin: 585,
        endMin: 645,
        room: null,
        teacherName: null,
        choiceGroup: null,
      },
    ]);
    assert.equal(pairs.length, 1);
    assert.equal(pairs[0]?.day, "Tuesday");
  });
});
