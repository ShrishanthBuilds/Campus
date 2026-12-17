import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SchedulePage from "./page";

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
  autoArrangeTeacherTimetable: vi.fn().mockResolvedValue({
    ok: true,
    data: {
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
  });

  it("hides teacher schedule instruction until the ? circle icon is clicked and supports Auto arrange classes", async () => {
    render(<SchedulePage />);

    await waitFor(() => {
      expect(screen.getByText("My Teaching Schedule (Monday – Saturday)")).toBeInTheDocument();
    });

    const helperPhrase = /Your combined teaching schedule across all your classes/i;
    expect(screen.queryByText(helperPhrase)).not.toBeInTheDocument();

    const helpBtn = screen.getByRole("button", { name: "Schedule instructions" });
    fireEvent.click(helpBtn);
    expect(screen.getByText(helperPhrase)).toBeInTheDocument();

    fireEvent.click(helpBtn);
    expect(screen.queryByText(helperPhrase)).not.toBeInTheDocument();

    const arrangeBtn = screen.getByRole("button", { name: "Auto arrange classes" });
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
});
