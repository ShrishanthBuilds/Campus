import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OnboardingPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

describe("OnboardingPage college/branch/semester/section selection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("aligns default branch with first college, updates options on college search/select, and completes student registration", async () => {
    const submittedBodies: unknown[] = [];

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
                  id: "u1",
                  email: "stu@example.com",
                  name: "Student One",
                  role: "student",
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/onboarding/catalog")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                universities: [{ id: "univ-1", name: "VTU", code: "VTU" }],
                colleges: [
                  { id: "col-a", name: "Alpha College", code: "ALP", universityId: "univ-1" },
                  { id: "col-b", name: "RVCE Bangalore", code: "RVCE", universityId: "univ-1" },
                ],
                branches: [
                  // Notice Alpha's branch is alphabetically AFTER Beta's branch
                  { id: "br-b", name: "Aerospace Engineering", code: "AE", collegeId: "col-b" },
                  { id: "br-a", name: "Computer Science", code: "CSE", collegeId: "col-a" },
                ],
                semesters: [
                  {
                    id: "sem-a",
                    name: "Semester 1",
                    code: "S1",
                    academicYear: "2026-27",
                    branchId: "br-a",
                  },
                  {
                    id: "sem-b",
                    name: "Semester 3",
                    code: "S3",
                    academicYear: "2026-27",
                    branchId: "br-b",
                  },
                ],
                sections: [
                  {
                    id: "sec-a",
                    name: "Section A",
                    code: "A",
                    semesterId: "sem-a",
                    branchId: "br-a",
                  },
                  {
                    id: "sec-b",
                    name: "Section B",
                    code: "B",
                    semesterId: "sem-b",
                    branchId: "br-b",
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/students/registration-status")) {
          return new Response(
            JSON.stringify({ ok: true, data: { profile: null, enrollment: null } }),
            { status: 200 },
          );
        }
        if (url.endsWith("/teachers/access-status")) {
          return new Response(JSON.stringify({ ok: true, data: { approvals: [] } }), {
            status: 200,
          });
        }
        if (url.endsWith("/teachers/hod-requests")) {
          return new Response(JSON.stringify({ ok: true, data: { requests: [] } }), {
            status: 200,
          });
        }
        if (url.endsWith("/students/register")) {
          submittedBodies.push(JSON.parse(String(init?.body ?? "{}")));
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                profile: {
                  id: "p1",
                  userId: "u1",
                  universityId: "univ-1",
                  collegeId: "col-b",
                  branchId: "br-b",
                  rollNumber: "1RV22AE010",
                },
                enrollment: {
                  id: "e1",
                  studentId: "u1",
                  sectionId: "sec-b",
                  status: "active",
                  verificationStatus: "pending",
                  verifiedAt: null,
                  rejectionReason: null,
                },
              },
            }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
      }),
    );

    render(<OnboardingPage />);

    // Step 0 -> Step 1
    await waitFor(() => {
      expect(screen.getByText(/How will you use SmartCampus AI/i)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 1: search college for RVCE -> auto-selects col-b
    const searchInput = await screen.findByPlaceholderText(/Type to search college/i);
    fireEvent.change(searchInput, { target: { value: "RVCE" } });

    const collegeSelect = screen.getByRole("combobox") as HTMLSelectElement;
    await waitFor(() => {
      expect(collegeSelect.value).toBe("col-b");
    });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 2: branch belongs to col-b
    const branchSelect = (await screen.findByRole("combobox")) as HTMLSelectElement;
    expect(screen.getByText("Aerospace Engineering")).toBeTruthy();
    expect(screen.queryByText("Computer Science")).toBeNull();
    fireEvent.change(branchSelect, { target: { value: "br-b" } });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 3: semester and section belong to br-b
    const semSelect = screen.getByLabelText(/Semester/i) as HTMLSelectElement;
    const secSelect = screen.getByLabelText(/Section/i) as HTMLSelectElement;
    fireEvent.change(semSelect, { target: { value: "sem-b" } });
    fireEvent.change(secSelect, { target: { value: "sec-b" } });
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }));

    // Step 4: roll number + Finish Setup
    const rollInput = screen.getByPlaceholderText(/e\.g\. 22CS045/i);
    fireEvent.change(rollInput, { target: { value: "1RV22AE010" } });
    fireEvent.click(screen.getByRole("button", { name: /Finish Setup/i }));

    await waitFor(() => {
      expect(submittedBodies.length).toBe(1);
    });
    expect(submittedBodies[0]).toEqual({
      universityId: "univ-1",
      collegeId: "col-b",
      branchId: "br-b",
      semesterId: "sem-b",
      sectionId: "sec-b",
      rollNumber: "1RV22AE010",
    });
  });
});
