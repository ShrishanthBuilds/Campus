import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExploreMindMap } from "./ExploreMindMap";

describe("ExploreMindMap", () => {
  afterEach(() => {
    cleanup();
  });

  it("moves light on node click, pauses at the feature node, then reaches the goal with Sign In CTA", () => {
    render(<ExploreMindMap signedIn={false} />);

    // Confirm old phrasing is completely gone
    expect(screen.queryByText(/What if user presses this button/i)).not.toBeInTheDocument();

    // Initially idle, waiting for user to press a node
    const goalRegion = screen.getByRole("region", { name: "Destination Goal" });
    expect(goalRegion).toHaveTextContent("Choose Any Feature Node");

    // Step 1: User presses "2. My Schedule" -> pauses at feature waiting for continuation click
    fireEvent.click(screen.getByRole("button", { name: /2\. My Schedule/i }));
    expect(goalRegion).toHaveTextContent("NEXT STEP (CLICK TO CONTINUE)");

    // Step 2: User presses continuation node -> arrives at goal with clean "Sign In" link
    fireEvent.click(screen.getByRole("button", { name: /Continue to Destination Goal/i }));
    expect(goalRegion).toHaveTextContent("Conflict-Free Weekly Schedule + Home Sync");
    expect(goalRegion).toHaveTextContent("/schedule");

    const signInLinks = screen.getAllByRole("link", { name: "Sign In" });
    expect(signInLinks.some((el) => el.getAttribute("href") === "/signin?next=%2Fschedule")).toBe(
      true,
    );
  });
});
