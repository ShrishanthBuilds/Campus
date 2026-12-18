import "@testing-library/jest-dom/vitest";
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

  it("removes old Academic Notes & Browse Modules clutter, renders Notes Mind Map per class, and hides Upload when unpermitted", async () => {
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
      if (url.endsWith("/classes")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              classes: [
                {
                  id: "cls-1",
                  name: "III SEM A",
                  permissions: { whoCanPostResources: "teachers_only" },
                  isTeacherInClass: false,
                  isCrInClass: false,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/classes/cls-1/capabilities")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { classId: "cls-1", canUpload: false, whoCanPostResources: "teachers_only" },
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
                  generatedName: "Binary Trees Notes",
                  mimeType: "application/pdf",
                  sizeBytes: 2048,
                  branchId: "b1",
                  semesterId: "sem1",
                  subjectId: "s1",
                  classId: "cls-1",
                  moduleName: "Module 2",
                  category: "notes",
                  version: 1,
                  status: "accepted",
                  uploadedById: "t1",
                  uploadedByName: "Prof. Rao",
                  summary: "Traversal & BST invariants",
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
      expect(screen.getAllByText("Binary Trees Notes").length).toBeGreaterThan(0);
    });

    // Old Academic Notes & Browse Modules filter UI must be completely gone
    expect(screen.queryByText(/Academic Notes & Resources/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Browse Modules")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("College")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Upload" })).not.toBeInTheDocument();

    // Mind Map structure & summary bar are rendered
    expect(screen.getAllByText("Data Structures").length).toBeGreaterThan(0);
    expect(screen.getByText(/NOTES SUMMARY/i)).toBeInTheDocument();

    const searchInput = screen.getByLabelText("Search class notes");
    fireEvent.change(searchInput, { target: { value: "trees" } });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/library/resources?q=trees&classId=cls-1"),
        expect.anything(),
      );
    });
  });

  it("shows top-right Upload button for permitted uploaders (CR/Teacher/Allowed Student)", async () => {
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
        if (url.endsWith("/classes")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                classes: [
                  {
                    id: "cls-1",
                    name: "III SEM A",
                    permissions: { whoCanPostResources: "teachers_cr" },
                    isTeacherInClass: false,
                    isCrInClass: true,
                  },
                ],
              },
            }),
            { status: 200 },
          );
        }
        if (url.includes("/classes/cls-1/capabilities")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: { classId: "cls-1", canUpload: true, whoCanPostResources: "teachers_cr" },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: { resources: [] } }), { status: 200 });
      }),
    );

    render(<NotesLibraryPage />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Upload" })).toBeInTheDocument();
    });
  });

  it("enforces single-open subject accordion, Telegram-style stack pagination, and inline Play/Download", async () => {
    const startHref = window.location.href;
    vi.stubGlobal("innerHeight", 768);

    const subjectANotes = Array.from({ length: 10 }, (_, idx) => ({
      id: `note-a-${idx + 1}`,
      originalName: `dsa-note-${idx + 1}.txt`,
      generatedName: `DSA Stack Note ${idx + 1}`,
      mimeType: "text/plain",
      sizeBytes: 1200 + idx,
      branchId: "b1",
      semesterId: "sem1",
      subjectId: "subj-a",
      classId: "cls-1",
      moduleName: "Module 1",
      category: "notes",
      version: 1,
      status: "accepted",
      uploadedById: "t1",
      uploadedByName: "Prof. Rao",
      summary: `DSA topic ${idx + 1}`,
      isBookmarked: false,
      subjectName: "Data Structures",
      subjectCode: "CS201",
      colorHex: "#0d9488",
      createdAt: `2026-12-0${(idx % 9) + 1}T10:00:00.000Z`,
    }));

    const subjectBNote = {
      id: "note-b-1",
      originalName: "os-intro.txt",
      generatedName: "OS Kernel Intro",
      mimeType: "text/plain",
      sizeBytes: 1024,
      branchId: "b1",
      semesterId: "sem1",
      subjectId: "subj-b",
      classId: "cls-1",
      moduleName: "Module 1",
      category: "notes",
      version: 1,
      status: "accepted",
      uploadedById: "t1",
      uploadedByName: "Prof. Rao",
      summary: "Process lifecycle",
      isBookmarked: false,
      subjectName: "Operating Systems",
      subjectCode: "CS202",
      colorHex: "#2563eb",
      createdAt: "2026-12-02T10:00:00.000Z",
    };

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
      if (url.endsWith("/classes")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              classes: [
                {
                  id: "cls-1",
                  name: "III SEM A",
                  permissions: { whoCanPostResources: "teachers_only" },
                  isTeacherInClass: false,
                  isCrInClass: false,
                },
              ],
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/classes/cls-1/capabilities")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { classId: "cls-1", canUpload: false, whoCanPostResources: "teachers_only" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/library/resources")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { resources: [...subjectANotes, subjectBNote] },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/files/note-a-1/signed-url?mode=inline")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { url: "/api/backend/files/note-a-1/content?sig=inline-sig" },
          }),
          { status: 200 },
        );
      }
      if (url.includes("/files/note-a-1/content?sig=inline-sig")) {
        return new Response("Live inline note preview text for DSA Stack Note 1", {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      }
      if (url.includes("/files/note-a-1/signed-url?mode=attachment")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: { url: "/api/backend/files/note-a-1/content?sig=dl-sig" },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    render(<NotesLibraryPage />);

    // First subject opens by default, second subject is closed
    await waitFor(() => {
      expect(screen.getAllByText("DSA Stack Note 1").length).toBeGreaterThan(0);
    });

    // Desktop stack shows << and >> controls and pages 1 / 3 (items 1-4 visible, 5 not rendered on page 1)
    expect(screen.getByText("1 / 3")).toBeInTheDocument();
    expect(screen.queryByText("DSA Stack Note 5")).not.toBeInTheDocument();
    const prevStackBtn = screen.getByRole("button", {
      name: "Previous notes stack for Data Structures",
    });
    const nextStackBtn = screen.getByRole("button", {
      name: "Next notes stack for Data Structures",
    });
    expect(prevStackBtn).toHaveTextContent("<<");
    expect(nextStackBtn).toHaveTextContent(">>");

    // Advance stack with >> button and go back with << button
    fireEvent.click(nextStackBtn);
    await waitFor(() => {
      expect(screen.getByText("2 / 3")).toBeInTheDocument();
      expect(screen.getAllByText("DSA Stack Note 5").length).toBeGreaterThan(0);
    });

    fireEvent.click(prevStackBtn);
    await waitFor(() => {
      expect(screen.getByText("1 / 3")).toBeInTheDocument();
      expect(screen.getAllByText("DSA Stack Note 1").length).toBeGreaterThan(0);
    });

    // Play opens the note in-place inside a modal Dialog (no route redirect)
    fireEvent.click(screen.getByRole("button", { name: "Open DSA Stack Note 1" }));
    await waitFor(() => {
      expect(
        screen.getByText("Live inline note preview text for DSA Stack Note 1"),
      ).toBeInTheDocument();
    });
    expect(window.location.href).toBe(startHref);

    // Close preview modal
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // Download requests signed attachment URL
    fireEvent.click(screen.getByRole("button", { name: "Download DSA Stack Note 1" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/files/note-a-1/signed-url?mode=attachment"),
        expect.anything(),
      );
    });

    // Clicking Subject B (Operating Systems) opens Subject B and closes Subject A
    const [dsaHeader] = screen.getAllByRole("button", { name: /Data Structures/i });
    const [osHeader] = screen.getAllByRole("button", { name: /Operating Systems/i });
    if (!dsaHeader || !osHeader) {
      throw new Error("Expected Data Structures and Operating Systems subject headers");
    }
    expect(dsaHeader).toHaveAttribute("aria-expanded", "true");
    expect(osHeader).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(osHeader);
    await waitFor(() => {
      expect(osHeader).toHaveAttribute("aria-expanded", "true");
      expect(dsaHeader).toHaveAttribute("aria-expanded", "false");
      expect(screen.getAllByText("OS Kernel Intro").length).toBeGreaterThan(0);
    });
  });
});
