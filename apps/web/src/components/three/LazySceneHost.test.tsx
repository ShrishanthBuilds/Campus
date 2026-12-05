import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LazySceneHost, resetSessionDowngradeForTest } from "./LazySceneHost";

describe("LazySceneHost gating", () => {
  beforeEach(() => {
    resetSessionDowngradeForTest();
    process.env.NEXT_PUBLIC_ENABLE_3D = "true";
    delete document.documentElement.dataset.perf;
  });

  it("renders CSS fallback Poster3D and no <canvas> when NEXT_PUBLIC_ENABLE_3D=false", () => {
    document.documentElement.dataset.perf = "high";
    process.env.NEXT_PUBLIC_ENABLE_3D = "false";
    const { container } = render(<LazySceneHost scene="home" />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector(".sc-poster")).toBeInTheDocument();
  });

  it("renders CSS fallback Poster3D and no <canvas> on LOW or MID tier", () => {
    document.documentElement.dataset.perf = "mid";
    const { container } = render(<LazySceneHost scene="assistant" compact />);
    expect(container.querySelector("canvas")).toBeNull();
    expect(container.querySelector(".sc-poster")).toBeInTheDocument();
  });
});
