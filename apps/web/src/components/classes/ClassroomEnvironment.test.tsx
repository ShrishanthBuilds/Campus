import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassRoomDto } from "@smartcampus/contracts";
import { ClassroomEnvironment } from "./ClassroomEnvironment";

const SAMPLE_CLASS: ClassRoomDto = {
  id: "cls-room-1",
  name: "CSE Sem 3 A",
  originalName: "CSE Sem 3 A",
  description: null,
  logoUrl: null,
  collegeId: "c1",
  collegeName: "VVIT",
  branchId: "b1",
  branchName: "CSE",
  semesterId: "s3",
  semesterLabel: "Sem 3",
  studentInviteCode: "CSE3A",
  teacherInviteCode: null,
  permissions: {
    whoCanSendMessages: "everyone",
    whoCanEditInfo: "teachers_only",
    whoCanPostResources: "teachers_cr",
  },
  classTeacher: {
    id: "t1",
    displayName: "Prof. Rao",
    email: "rao@test.edu",
    publicCode: null,
    isOwner: true,
  },
  teachers: [
    {
      id: "t1",
      displayName: "Prof. Rao",
      email: "rao@test.edu",
      publicCode: null,
      isOwner: true,
    },
  ],
  cr: { id: "u2", displayName: "Aarav", email: "aarav@test.edu" },
  memberCount: 2,
  pendingMemberCount: 0,
  pendingMembers: [],
  publicMembers: [],
  classMembers: [
    { id: "u2", name: "Aarav", email: "aarav@test.edu", isCr: true },
    { id: "u1", name: "Diya", email: "diya@test.edu", isCr: false },
  ],
  fileCount: 1,
  eventCount: 0,
  myMembershipStatus: "active",
  isTeacherInClass: false,
  isCrInClass: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  timetableEntries: [
    { day: "Monday", timeSlot: "09:00-10:00", subject: "Operating Systems", room: "LH-305" },
  ],
  timetableTimings: [],
  classSubjects: ["Operating Systems"],
  timetableSourceName: null,
  timetableUpdatedAt: null,
};

describe("ClassroomEnvironment", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders smartboard active lecture, teacher podium, CR desk, and student seating benches", () => {
    const onNavigate = vi.fn();
    render(
      <ClassroomEnvironment
        selectedClass={SAMPLE_CLASS}
        currentUserId="u1"
        currentUserRole="student"
        notes={[]}
        events={[]}
        assignments={[]}
        messages={[]}
        clockOverride={new Date(2026, 11, 14, 9, 15, 0)}
        onNavigateTab={onNavigate}
      />,
    );

    expect(screen.getByText("● IN SESSION")).toBeInTheDocument();
    expect(screen.getAllByText("Operating Systems").length).toBeGreaterThan(0);
    expect(screen.getByText("Prof. Rao")).toBeInTheDocument();
    expect(screen.getByText("Aarav")).toBeInTheDocument();
    expect(screen.getByText("Diya")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open Class Chat/i }));
    expect(onNavigate).toHaveBeenCalledWith("chat");
  });
});
