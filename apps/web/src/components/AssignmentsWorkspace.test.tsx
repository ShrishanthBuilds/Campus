import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssignmentsWorkspace } from "./AssignmentsWorkspace";

describe("AssignmentsWorkspace attachment & AI assignment creation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("supports uploading an attachment in Give Assignment and opening Make an assignment via AI", async () => {
    const attachmentUploads: string[] = [];
    const openedAiEvents: unknown[] = [];
    const onOpenAi = (e: Event) => openedAiEvents.push((e as CustomEvent).detail);
    window.addEventListener("sc-ai-chat-open", onOpenAi);

    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = String(input);
          if (url.endsWith("/auth/me")) {
            return new Response(
              JSON.stringify({
                ok: true,
                data: {
                  user: {
                    id: "t1",
                    email: "prof@smartcampus.edu",
                    name: "Prof. Rao",
                    role: "teacher",
                    branchIds: ["b1"],
                  },
                },
              }),
              { status: 200 },
            );
          }
          if (url.endsWith("/assignments")) {
            if (init?.method === "POST") {
              return new Response(
                JSON.stringify({
                  ok: true,
                  data: {
                    assignment: {
                      id: "asg-99",
                      title: "Tree Traversal Problems",
                      description: "Solve Q1-Q5",
                      classId: "cls-1",
                      className: "AIML Sem 3",
                      branchId: "b1",
                      semesterId: null,
                      sectionId: null,
                      subjectId: null,
                      subjectName: "DSA",
                      subjectCode: "CS201",
                      dueAt: "2026-12-25T18:00:00.000Z",
                      maxMarks: 100,
                      status: "active",
                      createdById: "t1",
                      createdByName: "Prof. Rao",
                      createdByRole: "teacher",
                      attachmentName: null,
                      attachmentMimeType: null,
                      attachmentSizeBytes: null,
                      hasAttachment: false,
                      submissionCount: 0,
                      totalStudents: 12,
                      mySubmission: null,
                      createdAt: "2026-12-18T10:00:00.000Z",
                      updatedAt: "2026-12-18T10:00:00.000Z",
                    },
                  },
                }),
                { status: 201 },
              );
            }
            return new Response(JSON.stringify({ ok: true, data: { assignments: [] } }), {
              status: 200,
            });
          }
          if (url.endsWith("/assignments/asg-99/attachment")) {
            attachmentUploads.push(url);
            return new Response(
              JSON.stringify({
                ok: true,
                data: { assignment: { id: "asg-99", hasAttachment: true } },
              }),
              { status: 200 },
            );
          }
          if (url.endsWith("/classes")) {
            return new Response(
              JSON.stringify({
                ok: true,
                data: {
                  classes: [
                    {
                      id: "cls-1",
                      name: "AIML Sem 3",
                      branchId: "b1",
                      isTeacherInClass: true,
                      isCrInClass: false,
                    },
                  ],
                },
              }),
              { status: 200 },
            );
          }
          return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
        }),
      );

      render(<AssignmentsWorkspace initialClassId="cls-1" />);

      const giveBtn = await screen.findByRole("button", { name: "Give Assignment" });
      fireEvent.click(giveBtn);

      const aiBtn = await screen.findByRole("button", { name: "Make an assignment via AI" });
      fireEvent.click(aiBtn);
      expect(openedAiEvents.length).toBe(1);
      expect((openedAiEvents[0] as { mode: string }).mode).toBe("assignment_builder");

      fireEvent.change(screen.getByPlaceholderText(/Module 3 Graph Algorithms/i), {
        target: { value: "Tree Traversal Problems" },
      });
      const dueInput = document.querySelector('input[type="datetime-local"]') as HTMLInputElement;
      fireEvent.change(dueInput, { target: { value: "2026-12-25T18:00" } });

      const fileInput = screen.getByLabelText("Upload assignment attachment") as HTMLInputElement;
      const sampleFile = new File(["Problem set 1"], "problems.txt", { type: "text/plain" });
      fireEvent.change(fileInput, { target: { files: [sampleFile] } });

      const submitButtons = screen.getAllByRole("button", { name: "Give Assignment" });
      fireEvent.click(submitButtons[submitButtons.length - 1]!);

      await waitFor(() => {
        expect(attachmentUploads.length).toBe(1);
      });
    } finally {
      window.removeEventListener("sc-ai-chat-open", onOpenAi);
    }
  });
});
