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

    const addButtons = screen.getAllByRole("button", { name: "Add Period" });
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

  it("shows Analyzing data during ai_thinking stage without OCR/thinking jargon", () => {
    const { rerender } = render(
      <ClassScheduleGrid
        classNameTitle="III SEM"
        entries={[]}
        canModify
        uploading
        uploadStage={{ stage: "reading", label: "Reading data…" }}
        saving={false}
        onUploadFile={vi.fn()}
        onSaveEntries={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getAllByText("Reading data…").length).toBeGreaterThan(0);
    expect(screen.queryByText(/AI is thinking|running OCR/i)).not.toBeInTheDocument();

    rerender(
      <ClassScheduleGrid
        classNameTitle="III SEM"
        entries={[]}
        canModify
        uploading
        uploadStage={{ stage: "ai_thinking", label: "Analyzing & sorting schedule data…" }}
        saving={false}
        onUploadFile={vi.fn()}
        onSaveEntries={vi.fn().mockResolvedValue(true)}
      />,
    );

    expect(screen.getByText("Analyzing data…")).toBeInTheDocument();
    expect(screen.getByText("Analyzing & sorting schedule data…")).toBeInTheDocument();
    expect(screen.queryByText(/AI is thinking/i)).not.toBeInTheDocument();
  });

  it("renders multi-period spans cleanly and lets users edit row timings", async () => {
    const onSaveEntries = vi.fn().mockResolvedValue(true);

    render(
      <ClassScheduleGrid
        classId="class-timing-1"
        classNameTitle="III SEM"
        entries={[
          { day: "Monday", timeSlot: "09:00-10:00", subject: "M3" },
          { day: "Saturday", timeSlot: "11:15-13:15", subject: "Sports" },
          { day: "Monday", timeSlot: "11:15-12:15", subject: "JAVA" },
          { day: "Monday", timeSlot: "12:15-13:15", subject: "OS" },
        ]}
        canModify
        uploading={false}
        saving={false}
        onUploadFile={vi.fn()}
        onSaveEntries={onSaveEntries}
      />,
    );

    const sportsBtn = screen.getByRole("button", { name: /Sports/i });
    const sportsTd = sportsBtn.closest("td");
    expect(sportsTd).toHaveAttribute("rowspan", "2");

    // Distinct subject background colours across subjects
    const m3Bg = screen.getByRole("button", { name: /M3/i }).style.backgroundColor;
    const javaBg = screen.getByRole("button", { name: /JAVA/i }).style.backgroundColor;
    const osBg = screen.getByRole("button", { name: /OS/i }).style.backgroundColor;
    const sportsBg = sportsBtn.style.backgroundColor;
    expect(new Set([m3Bg, javaBg, osBg, sportsBg]).size).toBe(4);

    // Top toolbar should NOT have "+ Time Slot" or "+ Add Period" — "+ Time Slot" sits below timing rows
    expect(screen.queryByRole("button", { name: "+ Add Period" })).not.toBeInTheDocument();
    const bottomSlotButtons = screen.getAllByRole("button", { name: "+ Time Slot" });
    expect(bottomSlotButtons).toHaveLength(1);
    expect(bottomSlotButtons[0]!.closest("tbody")).not.toBeNull();

    // Double-click time cell directly to edit timing inline (no separate dialog)
    fireEvent.doubleClick(screen.getByRole("button", { name: "Timing for 09:00-10:00" }));
    const inlineInput = screen.getByLabelText("Timing input for 09:00-10:00");
    fireEvent.change(inlineInput, { target: { value: "08:30-09:30" } });
    fireEvent.keyDown(inlineInput, { key: "Enter" });

    await waitFor(() => {
      expect(onSaveEntries).toHaveBeenCalledTimes(1);
    });
    const updated = onSaveEntries.mock.calls[0]![0] as Array<{
      day: string;
      timeSlot: string;
      subject: string;
    }>;
    expect(updated.find((e) => e.subject === "M3")?.timeSlot).toBe("08:30-09:30");
  });
});
