import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ProfilePage from "./page";

describe("ProfilePage hook stability & teacher rendering", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("transitions from loading to Teacher profile without React hook order errors (#310)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/auth/me")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                user: {
                  id: "t-1",
                  email: "puneeth@smartcampus.edu",
                  name: "Puneeth ay",
                  role: "teacher",
                  isProfilePublic: true,
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/profile")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                user: {
                  id: "t-1",
                  email: "puneeth@smartcampus.edu",
                  name: "Puneeth ay",
                  role: "teacher",
                  isProfilePublic: true,
                  createdAt: "2026-12-01T00:00:00.000Z",
                  tag: null,
                  bio: null,
                  githubUrl: null,
                  linkedinUrl: null,
                  photoUrl: null,
                },
                academic: null,
                classMembership: null,
                locks: { canEditAcademic: true },
                teachingPreferences: {
                  subjects: ["M3"],
                  subjectsByClass: { "c-1": ["M3"] },
                  classIds: ["c-1"],
                  classesCustomized: false,
                },
                availableClasses: [
                  {
                    id: "c-1",
                    name: "3rd sem AIML",
                    branchName: "AIML",
                    hasSchedule: true,
                    scheduleSubjects: ["M3", "DD&CO"],
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        return new Response(
          JSON.stringify({
            ok: true,
            data: { universities: [], colleges: [], branches: [], semesters: [], sections: [] },
          }),
          { status: 200 },
        );
      }),
    );

    render(<ProfilePage />);

    await waitFor(() => {
      expect(screen.getByDisplayValue("Puneeth ay")).toBeInTheDocument();
    });
    expect(screen.getByText(/Subjects You Teach/i)).toBeInTheDocument();
  });
});
