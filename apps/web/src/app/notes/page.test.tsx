import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import NotesLibraryPage from "./page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

describe("NotesLibraryPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("hides filter dropdowns/search button, shows results only when searching, and hides upload for students", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/auth/me")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              user: {
                id: "u1",
                email: "student@smartcampus.edu",
                name: "Student One",
                role: "student",
                branchIds: ["b1"],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/library/resources")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              resources: [
                {
                  id: "f1",
                  originalName: "trees.pdf",
                  generatedName: "CS201 - Trees Notes",
                  mimeType: "application/pdf",
                  sizeBytes: 1024,
                  branchId: "b1",
                  semesterId: "sem1",
                  subjectId: "s1",
                  moduleName: "Module 2",
                  category: "notes",
                  version: 1,
                  status: "accepted",
                  uploadedById: "t1",
                  uploadedByName: "Prof. Rao",
                  summary: "Binary trees",
                  isBookmarked: false,
                  subjectName: "Data Structures",
                  subjectCode: "CS201",
                  colorHex: "#0d9488",
                  createdAt: "2026-12-01T10:00:00.000Z",
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<NotesLibraryPage />);

    await waitFor(() => {
      expect(screen.getByText(/Type a keyword above to search notes for your class/i)).toBeTruthy();
    });

    expect(screen.queryByLabelText(/Filter by branch/i)).toBeNull();
    expect(screen.queryByLabelText(/Filter by semester/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /^Search$/i })).toBeNull();
    expect(screen.queryByText(/Upload Academic Resource/i)).toBeNull();
    expect(screen.queryByText(/CS201 - Trees Notes/i)).toBeNull();

    const searchInput = screen.getByLabelText(/Search resources/i);
    fireEvent.change(searchInput, { target: { value: "trees" } });

    await waitFor(() => {
      expect(screen.getByText("CS201 - Trees Notes")).toBeTruthy();
    });
  });

  it("shows Upload Academic Resource for CR users", async () => {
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
                  id: "u2",
                  email: "cr@smartcampus.edu",
                  name: "Class Rep",
                  role: "cr",
                  branchIds: ["b1"],
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
      }),
    );

    render(<NotesLibraryPage />);

    await waitFor(() => {
      expect(screen.getByText(/Upload Academic Resource/i)).toBeTruthy();
    });
  });
});
