import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCurrentUser } from "../lib/api";
import { AppShell } from "./AppShell";

const pushMock = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: pushMock }),
}));

vi.mock("../lib/api", () => ({
  fetchCurrentUser: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      user: {
        id: "u1",
        email: "teacher@smartcampus.local",
        name: "Prof. Teacher",
        photoUrl: null,
        role: "teacher",
        accountStatus: "active",
        emailVerified: true,
        branchIds: ["b1"],
        whatsappAccount: null,
      },
    },
  }),
  fetchNotifications: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      notifications: [
        {
          id: "n1",
          userId: "u1",
          type: "assignment_due",
          title: "Assignment Due Soon",
          body: "Submit Lab 3 before Friday.",
          branchId: "b1",
          semesterId: null,
          sectionId: null,
          classId: "cls-1",
          eventId: null,
          readAt: null,
          createdAt: "2026-12-17T10:00:00.000Z",
        },
      ],
      unreadCount: 1,
    },
  }),
  markNotificationRead: vi.fn().mockResolvedValue({
    ok: true,
    data: {
      notification: {
        id: "n1",
        readAt: "2026-12-17T10:01:00.000Z",
      },
    },
  }),
  logoutSession: vi.fn().mockResolvedValue({ ok: true, data: { revokedCount: 1 } }),
  recordGuestVisit: vi.fn(),
}));

describe("AppShell", () => {
  afterEach(() => {
    cleanup();
    pushMock.mockReset();
  });

  it("renders scrollable Notifications dialog that auto-marks read and redirects on click, plus Schedule nav", async () => {
    const { markNotificationRead } = await import("../lib/api");
    render(
      <AppShell>
        <div>Dashboard Child</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Notifications")).toBeInTheDocument();
    });
    expect(screen.queryByText("Approvals")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Schedule" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Timetable" })).not.toBeInTheDocument();

    const notifBtn = screen.getByLabelText("Notifications");
    fireEvent.click(notifBtn);
    await waitFor(() => {
      expect(screen.getByRole("dialog", { name: "Notifications" })).toBeInTheDocument();
    });
    expect(screen.queryByText("Remind")).not.toBeInTheDocument();
    expect(screen.queryByText("Mark all read")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Read" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Reminder hours before event")).not.toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText("Assignment Due Soon")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText("Assignment Due Soon"));
    await waitFor(() => {
      expect(markNotificationRead).toHaveBeenCalledWith("n1");
      expect(pushMock).toHaveBeenCalledWith("/classes?classId=cls-1&tab=assignments");
    });

    expect(screen.getByRole("link", { name: "Classes" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Notes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Events" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Assignments" })).not.toBeInTheDocument();
    const profileBtn = screen.getByRole("button", { name: /Prof\. Teacher/i });
    fireEvent.click(profileBtn);
    expect(screen.getByRole("menuitem", { name: "Profile" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Classes" })).not.toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: "Associations" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sign Out" })).toBeInTheDocument();
    expect(screen.queryByText("Registration")).not.toBeInTheDocument();
    expect(screen.getByText("Dashboard Child")).toBeInTheDocument();
  });

  it("renders Classes instead of Notes in the bottom dock for guest users", async () => {
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce({
      ok: false,
      error: { code: "UNAUTHORIZED", message: "Authentication required" },
    });

    render(
      <AppShell>
        <div>Guest Child</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getByRole("link", { name: "Classes" })).toBeInTheDocument();
    });
    expect(screen.queryByRole("link", { name: "Notes" })).not.toBeInTheDocument();
  });
});
