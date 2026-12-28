import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ClassRoomDto } from "@smartcampus/contracts";
import { ClassSettingsModal } from "./ClassSettingsModal";

const leaveClassMembershipMock = vi.fn();
const promoteClassAdminMock = vi.fn();
const deleteClassRoomMock = vi.fn();
const fetchClassJoinLogsMock = vi.fn();

vi.mock("../../lib/api", () => ({
  assignClassCr: vi.fn(),
  deleteClassRoom: (...args: unknown[]) => deleteClassRoomMock(...args),
  fetchClassJoinLogs: (...args: unknown[]) => fetchClassJoinLogsMock(...args),
  leaveClassMembership: (...args: unknown[]) => leaveClassMembershipMock(...args),
  promoteClassAdmin: (...args: unknown[]) => promoteClassAdminMock(...args),
  removeClassMember: vi.fn(),
  updateClassRoom: vi.fn(),
}));

function makeClass(overrides: Partial<ClassRoomDto> = {}): ClassRoomDto {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "CSE-A",
    originalName: "CSE-A",
    personalAlias: null,
    description: "Core section",
    logoUrl: null,
    collegeId: "44444444-4444-4444-8444-444444444444",
    collegeName: "Test College",
    branchId: "33333333-3333-4333-8333-333333333333",
    branchName: "CSE",
    semesterId: null,
    semesterLabel: "Sem 3",
    studentInviteCode: "JOIN1234",
    teacherInviteCode: null,
    permissions: {
      whoCanSendMessages: "everyone",
      whoCanEditInfo: "teachers_only",
      whoCanPostResources: "everyone",
    },
    classTeacher: {
      id: "owner-1",
      displayName: "Owner One",
      email: "owner@example.com",
      publicCode: null,
      isOwner: true,
    },
    teachers: [
      {
        id: "owner-1",
        displayName: "Owner One",
        email: "owner@example.com",
        publicCode: null,
        isOwner: true,
      },
    ],
    cr: null,
    memberCount: 2,
    pendingMemberCount: null,
    pendingMembers: [],
    publicMembers: [],
    classMembers: [],
    myMembershipStatus: "active",
    isTeacherInClass: false,
    isCrInClass: false,
    fileCount: 0,
    eventCount: 0,
    timetableEntries: [],
    timetableTimings: [],
    classSubjects: [],
    timetableSourceName: null,
    timetableUpdatedAt: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ClassSettingsModal leave & admin succession", () => {
  it("shows Leave Class with confirmation and no role labels for regular members", async () => {
    leaveClassMembershipMock.mockResolvedValue({ ok: true, data: { leftClassId: "11111111-1111-4111-8111-111111111111" } });
    const onLeft = vi.fn().mockResolvedValue(undefined);

    render(
      <ClassSettingsModal
        cls={makeClass()}
        currentUserId="member-1"
        onClose={vi.fn()}
        onUpdated={vi.fn().mockResolvedValue(undefined)}
        onDeleted={vi.fn().mockResolvedValue(undefined)}
        onLeft={onLeft}
      />,
    );

    const leaveBtn = screen.getByRole("button", { name: "Leave Class" });
    fireEvent.click(leaveBtn);

    const confirmDialog = screen.getByRole("alertdialog");
    expect(confirmDialog.textContent).not.toMatch(/\b(student|teacher|cr)\b/i);

    fireEvent.click(screen.getByRole("button", { name: "Confirm Leave" }));
    await waitFor(() => {
      expect(leaveClassMembershipMock).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
        undefined,
      );
      expect(onLeft).toHaveBeenCalledTimes(1);
    });
  });

  it("defaults owner leave transfer to the first-joined sub-admin and allows picking another member", async () => {
    fetchClassJoinLogsMock.mockResolvedValue({ ok: true, data: { joinLogs: [] } });
    leaveClassMembershipMock.mockResolvedValue({
      ok: true,
      data: { leftClassId: "11111111-1111-4111-8111-111111111111", transferredToUserId: "member-2" },
    });
    const onLeft = vi.fn().mockResolvedValue(undefined);

    render(
      <ClassSettingsModal
        cls={makeClass({
          isTeacherInClass: true,
          teachers: [
            {
              id: "owner-1",
              displayName: "Owner One",
              email: "owner@example.com",
              publicCode: null,
              isOwner: true,
            },
            {
              id: "sub-1",
              displayName: "First Sub",
              email: "sub1@example.com",
              publicCode: null,
              isOwner: false,
            },
            {
              id: "sub-2",
              displayName: "Second Sub",
              email: "sub2@example.com",
              publicCode: null,
              isOwner: false,
            },
          ],
          classMembers: [
            {
              id: "member-2",
              name: "Member Two",
              email: "m2@example.com",
              isProfilePublic: true,
              photoUrl: null,
              isCr: false,
            },
          ],
        })}
        currentUserId="owner-1"
        onClose={vi.fn()}
        onUpdated={vi.fn().mockResolvedValue(undefined)}
        onDeleted={vi.fn().mockResolvedValue(undefined)}
        onLeft={onLeft}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave Class" }));

    const select = screen.getByLabelText("New class admin") as HTMLSelectElement;
    expect(select.value).toBe("sub-1");
    expect(screen.getByRole("alertdialog").textContent).toContain("First Sub");

    fireEvent.change(select, { target: { value: "member-2" } });
    fireEvent.click(screen.getByRole("button", { name: "Make Admin & Leave" }));

    await waitFor(() => {
      expect(leaveClassMembershipMock).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-111111111111",
        { transferToUserId: "member-2" },
      );
      expect(onLeft).toHaveBeenCalledTimes(1);
    });
  });

  it("lets a sole admin with no other members go straight to Delete Class confirmation", async () => {
    fetchClassJoinLogsMock.mockResolvedValue({ ok: true, data: { joinLogs: [] } });

    render(
      <ClassSettingsModal
        cls={makeClass({
          isTeacherInClass: true,
          classMembers: [],
        })}
        currentUserId="owner-1"
        onClose={vi.fn()}
        onUpdated={vi.fn().mockResolvedValue(undefined)}
        onDeleted={vi.fn().mockResolvedValue(undefined)}
        onLeft={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Leave Class" }));
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.textContent).toContain("only member left");
    const deleteButtons = screen.getAllByRole("button", { name: "Delete Class" });
    fireEvent.click(deleteButtons[deleteButtons.length - 1]!);

    expect(screen.getByText(/Delete “CSE-A” permanently\?/)).toBeTruthy();
  });
});
