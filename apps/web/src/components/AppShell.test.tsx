import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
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
  it("renders Profile and Settings in navigation and omits Registration from main menu", async () => {
    render(
      <AppShell>
        <div>Dashboard Child</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(screen.getAllByText("Profile").length).toBeGreaterThan(0);
    });
    expect(screen.getAllByText("Settings").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Associations").length).toBeGreaterThan(0);
    expect(screen.queryByText("Registration")).not.toBeInTheDocument();
    expect(screen.getByText("Dashboard Child")).toBeInTheDocument();
  });
});
