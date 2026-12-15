import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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
        email: "hod@smartcampus.local",
        name: "CSE HOD",
        photoUrl: null,
        role: "hod",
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
  logoutSession: vi.fn().mockResolvedValue({ ok: true, data: { revokedCount: 1 } }),
  recordGuestVisit: vi.fn(),
}));

describe("AppShell", () => {
  it("renders top-right Approvals, Notifications, and Profile dropdown while keeping bottom dock clean", async () => {
    render(
      <AppShell>
        <div>Dashboard Child</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getByText("Approvals")).toBeInTheDocument();
    });
    expect(screen.getByLabelText("Notifications")).toBeInTheDocument();
    const profileBtn = screen.getByRole("button", { name: /CSE HOD/i });
    fireEvent.click(profileBtn);
    expect(screen.getByRole("menuitem", { name: "Profile" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Associations" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Settings" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Sign Out" })).toBeInTheDocument();
    expect(screen.queryByText("Registration")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Notes" })).not.toBeInTheDocument();
    expect(screen.getByText("Dashboard Child")).toBeInTheDocument();
  });
});
