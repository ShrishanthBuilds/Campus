import { describe, expect, it } from "vitest";
import type { ClassRoomDto } from "@smartcampus/contracts";
import { resolveRealCurrentAndNext } from "./schedule-next";

function makeClass(entries: ClassRoomDto["timetableEntries"]): ClassRoomDto {
  return {
    id: "cls-1",
    name: "CSE Sem 3 A",
    originalName: "CSE Sem 3 A",
    description: null,
    logoUrl: null,
    collegeId: "col-1",
    collegeName: "VVIT",
    branchId: "br-1",
    branchName: "CSE",
    semesterId: "sem-1",
    semesterLabel: "Sem 3",
    studentInviteCode: "INV123",
    teacherInviteCode: null,
    permissions: {
      whoCanSendMessages: "everyone",
      whoCanEditInfo: "teachers_only",
      whoCanPostResources: "teachers_cr",
    },
    classTeacher: {
      id: "t-1",
      displayName: "Prof. Rao",
      email: "rao@test.edu",
      publicCode: null,
      isOwner: true,
    },
    teachers: [
      {
        id: "t-1",
        displayName: "Prof. Rao",
        email: "rao@test.edu",
        publicCode: null,
        isOwner: true,
      },
    ],
    cr: null,
    memberCount: 24,
    pendingMemberCount: 0,
    pendingMembers: [],
    publicMembers: [],
    classMembers: [],
    fileCount: 2,
    eventCount: 1,
    myMembershipStatus: "active",
    isTeacherInClass: false,
    isCrInClass: false,
    createdAt: "2026-12-01T00:00:00.000Z",
    timetableEntries: entries,
    timetableTimings: [],
    classSubjects: ["Operating Systems", "Data Structures"],
    timetableSourceName: null,
    timetableUpdatedAt: null,
  };
}

describe("resolveRealCurrentAndNext", () => {
  it("returns LIVE NOW and UP NEXT from real joined class schedule without fake demo slots", () => {
    const monday0920 = new Date(2026, 11, 14, 9, 20, 0);
    const result = resolveRealCurrentAndNext({
      role: "student",
      classes: [
        makeClass([
          { day: "Monday", timeSlot: "09:00-10:00", subject: "Operating Systems", room: "LH-305" },
          { day: "Monday", timeSlot: "10:00-10:15", subject: "Tea Break" },
          { day: "Monday", timeSlot: "10:15-11:15", subject: "Data Structures", room: "LH-305" },
          { day: "Tuesday", timeSlot: "09:00-10:00", subject: "Discrete Math", room: "LH-202" },
        ]),
      ],
      now: monday0920,
    });

    expect(result.current?.subject).toBe("Operating Systems");
    expect(result.current?.minutesRemaining).toBe(40);
    expect(result.current?.room).toBe("LH-305");
    expect(result.next?.subject).toBe("Data Structures");
    expect(result.next?.dayShort).toBe("Today");
    expect(result.next?.startsInMinutes).toBe(55);
    expect(result.upcoming).toHaveLength(2);
    expect(result.upcoming[1]?.subject).toBe("Discrete Math");
    expect(result.upcoming[1]?.dayShort).toBe("Tomorrow");
  });

  it("prioritizes committed studentSchedulePlan over raw class schedule", () => {
    const monday0830 = new Date(2026, 11, 14, 8, 30, 0);
    const result = resolveRealCurrentAndNext({
      role: "student",
      timetable: {
        studentSchedulePlan: [
          {
            day: "Monday",
            timeSlot: "09:00-10:00",
            subject: "DSA Lab (Batch B1)",
            classLabel: "CSE Sem 3 A",
            classId: "cls-1",
            kind: "lecture",
            batch: null,
            generated: false,
            room: "Lab-2",
          },
        ],
      },
      classes: [makeClass([{ day: "Monday", timeSlot: "09:00-10:00", subject: "Java Theory" }])],
      now: monday0830,
    });

    expect(result.current).toBeNull();
    expect(result.next?.subject).toBe("DSA Lab (Batch B1)");
    expect(result.next?.room).toBe("Lab-2");
    expect(result.next?.startsInMinutes).toBe(30);
  });

  it("returns zero slots when a real user has no schedule data (no fake demo leakage)", () => {
    const result = resolveRealCurrentAndNext({
      role: "student",
      timetable: { entries: [], studentSchedulePlan: [] },
      classes: [],
      nowPayload: { currentClass: null, nextClass: null },
      now: new Date(2026, 11, 14, 9, 20, 0),
    });

    expect(result.current).toBeNull();
    expect(result.next).toBeNull();
    expect(result.totalSlots).toBe(0);
  });
});
