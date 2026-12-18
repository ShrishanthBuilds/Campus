import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthSignInPanel } from "./AuthSignInPanel";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

describe("AuthSignInPanel OAuth error feedback", () => {
  afterEach(() => {
    cleanup();
  });

  it("shows a helpful error banner when redirected back with oauthError=state_mismatch", () => {
    render(<AuthSignInPanel oauthError="state_mismatch" />);

    expect(
      screen.getByText(/session expired or came from a different browser tab\/host/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign in with Google/i })).toBeInTheDocument();
  });

  it("opens signup mode cleanly when initialMode=signup", () => {
    render(<AuthSignInPanel initialMode="signup" />);

    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create Account" })).toBeInTheDocument();
  });
});
