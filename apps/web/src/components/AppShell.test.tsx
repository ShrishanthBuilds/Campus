import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchCurrentUser } from "../lib/api";
import { AppShell } from "./AppShell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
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
    data: { notifications: [], unreadCount: 0 },
  }),
  markNotificationRead: vi.fn().mockResolvedValue({ ok: true, data: { notification: {} } }),
  markAllNotificationsRead: vi.fn().mockResolvedValue({ ok: true, data: { updatedCount: 0 } }),
  logoutSession: vi.fn().mockResolvedValue({ ok: true, data: { revokedCount: 1 } }),
  recordGuestVisit: vi.fn(),
}));

describe("AppShell", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders top-right Approvals, Notifications, and Profile dropdown while keeping bottom dock clean", async () => {
    render(
      <AppShell>
        <div>Dashboard Child</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getByText("Approvals")).toBeInTheDocument();
    });
    const notifBtn = screen.getByLabelText("Notifications");
    expect(notifBtn).toBeInTheDocument();
    fireEvent.click(notifBtn);
    await waitFor(() => {
      expect(screen.getByRole("menu", { name: "Notifications menu" })).toBeInTheDocument();
    });
    expect(screen.queryByText("Remind")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Reminder hours before event")).not.toBeInTheDocument();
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
