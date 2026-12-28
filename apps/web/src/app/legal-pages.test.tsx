import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AuthSignInPanel } from "../components/AuthSignInPanel";
import { ExploreMindMap } from "../components/explore/ExploreMindMap";
import { PublicLegalFooter } from "../components/PublicLegalFooter";
import PrivacyPolicyPage from "./privacy/page";
import TermsOfServicePage from "./terms/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
  }),
}));

function expectLegalLinks(container: HTMLElement) {
  const expected = [
    { name: "Home", href: "/" },
    { name: "Privacy Policy", href: "/privacy" },
    { name: "Terms of Service", href: "/terms" },
    { name: "Sign In", href: "/signin" },
  ];

  for (const item of expected) {
    const matches = Array.from(container.querySelectorAll(`a[href="${item.href}"]`));
    expect(matches.length, `Expected link to ${item.href}`).toBeGreaterThan(0);
    expect(
      matches.some((el) => el.textContent?.toLowerCase().includes(item.name.toLowerCase())),
      `Expected link text "${item.name}" for ${item.href}`,
    ).toBe(true);
  }
}

describe("CampusArc public legal pages and links", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders the Privacy Policy page with key disclosures and legal links", () => {
    const { container } = render(<PrivacyPolicyPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: /CampusArc Privacy Policy/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        level: 2,
        name: /Google API Services User Data Policy/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Limited Use requirements/i)).toBeInTheDocument();
    expect(screen.getAllByText(/scrypt/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/PostgreSQL/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/smartcampus_session/i)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Optional AI.*OCR Processing/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Strict account-scoped isolation/i)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Data Retention & Deletion Instructions/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Children & Student Notice/i })).toBeInTheDocument();
    const emailLink = screen.getByRole("link", { name: "Shrishanthsandigawad1@gmail.com" });
    expect(emailLink).toHaveAttribute("href", "mailto:Shrishanthsandigawad1@gmail.com");
    expect(screen.queryByText(/Note for operators/i)).not.toBeInTheDocument();
    expectLegalLinks(container);
  });

  it("renders the Terms of Service page with role rules, disclaimers, and legal links", () => {
    const { container } = render(<TermsOfServicePage />);

    expect(
      screen.getByRole("heading", { level: 1, name: /CampusArc Terms of Service/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Acceptance of Terms/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Accounts & Role Responsibilities/i })).toBeInTheDocument();
    expect(screen.getAllByText(/Class Representatives \(CRs\)/i).length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { level: 2, name: /AI-Assisted Features Disclaimer/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Suspension & Termination/i })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { level: 2, name: /Disclaimers & Limitation of Liability/i }),
    ).toBeInTheDocument();
    const emailLink = screen.getByRole("link", { name: "Shrishanthsandigawad1@gmail.com" });
    expect(emailLink).toHaveAttribute("href", "mailto:Shrishanthsandigawad1@gmail.com");
    expect(screen.queryByText(/Note for operators/i)).not.toBeInTheDocument();
    expectLegalLinks(container);
  });

  it("renders PublicLegalFooter with Home, Privacy Policy, Terms of Service, and Sign In links", () => {
    const { container } = render(<PublicLegalFooter currentPath="/privacy" />);

    expectLegalLinks(container);
    expect(container.querySelector('a[href="/privacy"]')).toHaveAttribute("aria-current", "page");
  });

  it("surfaces public legal links on ExploreMindMap for unauthenticated visitors", () => {
    const { container } = render(<ExploreMindMap signedIn={false} />);

    expect(screen.getByRole("heading", { level: 1, name: /How CampusArc Works/i })).toBeInTheDocument();
    expectLegalLinks(container);
  });

  it("surfaces public legal links on AuthSignInPanel", () => {
    const { container } = render(<AuthSignInPanel />);

    expect(screen.getByRole("button", { name: /Sign in with Google/i })).toBeInTheDocument();
    expectLegalLinks(container);
  });
});
