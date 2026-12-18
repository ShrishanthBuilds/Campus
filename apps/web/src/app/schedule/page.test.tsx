import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SchedulePage from "./page";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, replace: vi.fn() }),
}));

vi.mock("../../lib/api", () => ({
  fetchCurrentUser: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      user: {
        id: "t1",
        email: "teacher@smartcampus.local",
        name: "Prof. Rao",
        photoUrl: null,
        role: "teacher",
        accountStatus: "active",
        emailVerified: true,
        branchIds: ["b1"],
        whatsappAccount: null,
      },
    },
  }),
  fetchTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: { entries: [], matchedClasses: [] },
  }),
  fetchClasses: vi.fn().mockResolvedValue({
    ok: true,
    data: { classes: [] },
  }),
  getProfileOverride: vi.fn().mockReturnValue(null),
  autoArrangeStudentTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      arranged: true,
      needsInput: [],
      entries: [
        {
          day: "Monday",
          timeSlot: "09:00-10:00",
          classId: "c1",
          classLabel: "III SEM A",
          subject: "M3",
          room: "LH-305",
          kind: "lecture",
          batch: null,
          generated: false,
        },
      ],
      hardConflicts: [],
      diff: { added: 1, removed: 0, kept: 0 },
      planHash: "a".repeat(64),
      baseVersion: 0,
      includeStudyBlocks: false,
      matchedClasses: ["III SEM A"],
      summary: "Arranged 1 class slot across III SEM A.",
    },
  }),
  commitStudentTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: { savedCount: 1, version: 1, planHash: "a".repeat(64) },
  }),
  autoArrangeTeacherTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      arranged: true,
      entries: [
        {
          day: "Monday",
          timeSlot: "09:00-10:00",
          classId: "c1",
          classLabel: "AIML A",
          subject: "Deep Learning",
          room: null,
        },
      ],
      matchedClasses: ["AIML A"],
      conflictedSkipped: [],
      summary: "Arranged 1 slot across AIML A.",
      aiPowered: true,
      needsConfiguration: false,
      matchedCount: 1,
      previewOnly: true,
    },
  }),
  applyTeacherTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: { savedCount: 1, matchedClasses: ["AIML A"] },
  }),
  extractTeacherTimetableUpload: vi.fn(),
  saveClassTimetableEntries: vi.fn(),
  uploadClassTimetableFile: vi.fn(),
}));

describe("SchedulePage", () => {
  afterEach(() => {
    cleanup();
    pushMock.mockReset();
  });

  it("hides help until ? is clicked, links Customize to Profile teaching, and confirms Auto Arrange", async () => {
    render(<SchedulePage />);

    await waitFor(() => {
      expect(screen.getByText("My Teaching Schedule")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Class Schedule \(Monday/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Department")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Semester")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Year")).not.toBeInTheDocument();

    expect(screen.getByRole("link", { name: "Customize" })).toHaveAttribute(
      "href",
      "/profile#teaching",
    );

    const helperPhrase = /Select the subjects and classes you teach|Auto Arrange/i;
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    const helpBtn = screen.getByRole("button", { name: "Schedule help" });
    fireEvent.click(helpBtn);
    expect(screen.getByRole("note")).toHaveTextContent(helperPhrase);

    fireEvent.click(helpBtn);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    const arrangeBtn = screen.getByRole("button", { name: "Auto Arrange" });
    fireEvent.click(arrangeBtn);

    await waitFor(() => {
      expect(screen.getByText("Apply this schedule?")).toBeInTheDocument();
    });

    const confirmBtn = screen.getByRole("button", { name: "Apply Schedule" });
    fireEvent.click(confirmBtn);

    const { applyTeacherTimetable } = await import("../../lib/api");
    await waitFor(() => {
      expect(applyTeacherTimetable).toHaveBeenCalled();
    });
  });

  it("prompts to configure teaching subjects and redirects to /profile#teaching when unconfigured", async () => {
    const { autoArrangeTeacherTimetable } = await import("../../lib/api");
    vi.mocked(autoArrangeTeacherTimetable).mockResolvedValueOnce({
      ok: true,
      data: {
        arranged: false,
        needsConfiguration: true,
        aiPowered: false,
        matchedCount: 0,
        matchedClasses: [],
        conflictedSkipped: [],
        entries: [],
        summary: "Configure subjects first.",
        previewOnly: true,
      },
    });

    render(<SchedulePage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Auto Arrange" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Auto Arrange" }));
    await waitFor(() => {
      expect(screen.getByText("Set Up Teaching Subjects?")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Configure Now" }));
    expect(pushMock).toHaveBeenCalledWith("/profile#teaching");
  });

  it("supports student-perspective Auto Arrange with confirmation and commit", async () => {
    const { fetchCurrentUser, commitStudentTimetable } = await import("../../lib/api");
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce({
      ok: true,
      data: {
        user: {
          id: "s1",
          email: "student@smartcampus.local",
          name: "Rahul",
          photoUrl: null,
          role: "student",
          accountStatus: "active",
          emailVerified: true,
          branchIds: ["b1"],
          whatsappAccount: null,
        },
      },
    });

    render(<SchedulePage />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Auto Arrange" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Auto Arrange" }));
    await waitFor(() => {
      expect(screen.getByText("Apply your schedule?")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Apply Schedule" }));
    await waitFor(() => {
      expect(commitStudentTimetable).toHaveBeenCalled();
    });
  });
});
