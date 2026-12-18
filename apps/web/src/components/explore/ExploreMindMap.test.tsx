import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ExploreMindMap } from "./ExploreMindMap";

describe("ExploreMindMap", () => {
  afterEach(() => {
    cleanup();
  });

  it("lights up the path to the next redirecting goal when 'What if user presses this button?' is clicked", () => {
    render(<ExploreMindMap signedIn={false} />);

    const triggers = screen.getAllByRole("button", { name: "What if user presses this button?" });
    expect(triggers.length).toBeGreaterThanOrEqual(6);

    // Click the "Real Schedule & Auto Arrange" button (2nd branch)
    fireEvent.click(triggers[1]!);

    const goalRegion = screen.getByRole("region", { name: "Next Redirecting Goal" });
    expect(goalRegion).toHaveTextContent("Conflict-Free Personal Schedule + Home Sync");
    expect(goalRegion).toHaveTextContent("/schedule");
    expect(screen.getByRole("link", { name: /Sign In to Reach This Goal/i })).toHaveAttribute(
      "href",
      "/signin?next=%2Fschedule",
    );
  });
});
