import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deriveTimingsFromSchedule,
  extractScheduleSubjectsFromEntries,
  matchManualSubjectsToSchedule,
} from "./teaching-subjects.js";

describe("teaching-subjects & schedule timing helpers", () => {
  it("extracts distinct schedule subjects ignoring breaks and batch tags", () => {
    const subjects = extractScheduleSubjectsFromEntries([
      { subject: "M3" },
      { subject: "DSA(B1) / AEC(B2)" },
      { subject: "Tea Break" },
      { subject: "M3 (Tutorial)" },
      { subject: "OS" },
    ]);
    assert.deepEqual(subjects, ["M3", "DSA", "AEC", "OS"]);
  });

  it("auto-matches manual teacher subjects to newly uploaded schedule subjects by similarity", () => {
    const matched = matchManualSubjectsToSchedule(
      ["Operating Systems", "dsa", "Digital Design"],
      ["M3", "DD&CO", "JAVA", "OS", "Data Structures and Applications"],
    );
    assert.deepEqual(matched, ["OS", "Data Structures and Applications", "DD&CO"]);
  });

  it("derives sorted period and break timings from uploaded timetable data", () => {
    const timings = deriveTimingsFromSchedule(
      [
        { day: "Monday", timeSlot: "09:00-10:00", subject: "M3", room: null, teacherName: null },
        { day: "Monday", timeSlot: "10:00-11:00", subject: "DSA", room: null, teacherName: null },
        { day: "Monday", timeSlot: "14:00-14:50", subject: "JAVA", room: null, teacherName: null },
        { day: "Monday", timeSlot: "14:50-15:50", subject: "OS", room: null, teacherName: null },
        {
          day: "Tuesday",
          timeSlot: "14:00-15:50",
          subject: "DSA Lab",
          room: null,
          teacherName: null,
        },
      ],
      "9:00 AM to 10:00 AM | 10:00 AM to 11:00 AM | 11:00 AM to 11:15 AM TEA BREAK | 1:15 PM to 2:00 PM LUNCH BREAK",
    );
    assert.deepEqual(timings, [
      { id: "09:00-10:00" },
      { id: "10:00-11:00" },
      { id: "11:00-11:15", isBreak: true },
      { id: "13:15-14:00", isBreak: true },
      { id: "14:00-14:50" },
      { id: "14:50-15:50" },
    ]);
  });
});
