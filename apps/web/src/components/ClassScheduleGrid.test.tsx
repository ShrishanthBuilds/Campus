import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ClassScheduleGrid } from "./ClassScheduleGrid";

describe("ClassScheduleGrid", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders a Monday-Saturday grid where teacher or CR can click cells to add, edit, or remove periods", async () => {
    const onSaveEntries = vi.fn().mockResolvedValue(true);

    render(
      <ClassScheduleGrid
        classNameTitle="AIML A"
        entries={[
          {
            day: "Monday",
            timeSlot: "09:00-10:00",
            subject: "Deep Learning",
            teacherName: "Prof. Rao",
            room: "301",
          },
        ]}
        canModify
        uploading={false}
        saving={false}
        onUploadFile={vi.fn()}
        onSaveEntries={onSaveEntries}
      />,
    );

    expect(screen.getByText("Class Schedule (Monday – Saturday)")).toBeInTheDocument();
    expect(screen.getByText("Deep Learning")).toBeInTheDocument();

    const addButtons = screen.getAllByRole("button", { name: "+ Add Period" });
    expect(addButtons.length).toBeGreaterThan(5);

    fireEvent.click(addButtons[1]!);
    const subjectInput = screen.getByPlaceholderText(/Machine Learning/i);
    fireEvent.change(subjectInput, { target: { value: "NLP" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Class" }));

    await waitFor(() => {
      expect(onSaveEntries).toHaveBeenCalledTimes(1);
    });
    const savedArg = onSaveEntries.mock.calls[0]![0] as Array<{ subject: string }>;
    expect(savedArg.some((e) => e.subject === "NLP")).toBe(true);

    // Click existing period cell to open edit/remove controls
    fireEvent.click(screen.getByText("Deep Learning"));
    expect(screen.getByRole("button", { name: "Remove Class" })).toBeInTheDocument();
  });
});
