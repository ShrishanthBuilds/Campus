import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useReveal } from "./useReveal";
import { useTilt } from "./useTilt";

function RevealBox() {
  const ref = useReveal<HTMLDivElement>();
  return (
    <div ref={ref} className="sc-reveal">
      Reveal me
    </div>
  );
}

function TiltBox() {
  const ref = useTilt<HTMLDivElement>(10);
  return (
    <div ref={ref} className="sc-tilt">
      Tilt me
    </div>
  );
}

describe("motion hooks", () => {
  beforeEach(() => {
    delete document.documentElement.dataset.perf;
    delete document.documentElement.dataset.motion;
  });

  it("immediately reveals .sc-reveal elements on LOW perf tier", () => {
    document.documentElement.dataset.perf = "low";
    const { container } = render(<RevealBox />);
    const el = container.querySelector(".sc-reveal");
    expect(el?.classList.contains("is-in")).toBe(true);
  });

  it("renders TiltBox safely on LOW tier without applying inline transform", () => {
    document.documentElement.dataset.perf = "low";
    const { container } = render(<TiltBox />);
    const el = container.querySelector(".sc-tilt") as HTMLElement | null;
    expect(el?.style.transform).toBe("");
  });
});
