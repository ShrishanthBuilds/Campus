"use client";

import { useEffect, useRef } from "react";

function drawStudioBook(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angle: number,
  coverColor: string,
  spineColor: string,
  hasElasticBand = false,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 20;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;

  ctx.fillStyle = coverColor;
  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, 8);
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = spineColor;
  ctx.fillRect(-w * 0.5 + 14, -h * 0.5 + 2, 4, h - 4);

  if (hasElasticBand) {
    ctx.fillStyle = "rgba(45, 48, 50, 0.55)";
    ctx.fillRect(w * 0.5 - 24, -h * 0.5, 9, h);
  }

  ctx.fillStyle = "rgba(220, 224, 226, 0.35)";
  ctx.fillRect(w * 0.5 - 5, -h * 0.5 + 5, 4, h - 10);
  ctx.restore();
}

function drawStudioLaptop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angle: number,
  openMode: boolean,
  bodyLight: string,
  bodyDark: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(0, 0, 0, 0.5)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 10;

  const bodyGrad = ctx.createLinearGradient(-w * 0.5, -h * 0.5, w * 0.5, h * 0.5);
  bodyGrad.addColorStop(0, bodyLight);
  bodyGrad.addColorStop(1, bodyDark);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.roundRect(-w * 0.5, -h * 0.5, w, h, 12);
  ctx.fill();

  ctx.shadowColor = "transparent";
  if (openMode) {
    ctx.fillStyle = "#3A3E41";
    ctx.beginPath();
    ctx.roundRect(-w * 0.42, -h * 0.16, w * 0.84, h * 0.36, 5);
    ctx.fill();

    ctx.fillStyle = "rgba(20, 24, 26, 0.92)";
    for (let row = 0; row < 4; row += 1) {
      for (let col = 0; col < 10; col += 1) {
        ctx.fillRect(
          -w * 0.4 + col * (w * 0.08),
          -h * 0.13 + row * (h * 0.08),
          w * 0.068,
          h * 0.062,
        );
      }
    }

    ctx.fillStyle = "rgba(90, 94, 98, 0.45)";
    ctx.beginPath();
    ctx.roundRect(-w * 0.16, h * 0.24, w * 0.32, h * 0.2, 4);
    ctx.fill();

    ctx.fillStyle = "#0F1214";
    ctx.beginPath();
    ctx.roundRect(-w * 0.48, -h * 0.48, w * 0.96, h * 0.28, 6);
    ctx.fill();
  } else {
    ctx.fillStyle = "rgba(32, 36, 38, 0.32)";
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, h) * 0.075, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(32, 36, 38, 0.24)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-w * 0.44, h * 0.44);
    ctx.lineTo(w * 0.44, h * 0.44);
    ctx.stroke();
  }
  ctx.restore();
}

function drawStudioPen(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  length: number,
  angle: number,
  barrelColor: string,
  trimColor: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetX = 3;
  ctx.shadowOffsetY = 5;

  ctx.fillStyle = barrelColor;
  ctx.beginPath();
  ctx.roundRect(-length * 0.5, -4, length * 0.86, 8, 4);
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.fillStyle = trimColor;
  ctx.fillRect(length * 0.04, -4.5, 5, 9);
  ctx.fillRect(-length * 0.32, -5.5, length * 0.26, 2.2);

  ctx.beginPath();
  ctx.moveTo(length * 0.36, -3.5);
  ctx.lineTo(length * 0.5, 0);
  ctx.lineTo(length * 0.36, 3.5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Persistent 2D-canvas studio-desk backdrop.
 * - Dark mode: Matte obsidian-black (#050505 -> #0B120E) desk with upper-right &
 *   lower-left emerald-green glows, corner fold lines, 2 matte-gray books,
 *   2 silver-gray laptops, and 4 metallic gray pens along the outer corners.
 * - Light mode ("Studio Journal"): Warm cream/parchment paper sheets with faint
 *   paper creases and 2 books, 2 laptops, and 2 ink pens in outer corners.
 */
export function CosmicDotCanvas({
  count: _count = 42,
  className = "",
}: {
  readonly count?: number;
  readonly className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = window.innerWidth || 1280;
    let height = window.innerHeight || 720;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const drawBackdrop = () => {
      width = window.innerWidth || 1280;
      height = window.innerHeight || 720;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      const isLight = document.documentElement.dataset.theme === "light";
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const scale = Math.min(width / 1280, height / 720);
      const s = Math.max(0.65, Math.min(1.15, scale));

      if (isLight) {
        // Light Mode ("Studio Journal")
        ctx.save();
        ctx.shadowColor = "rgba(84, 64, 42, 0.1)";
        ctx.shadowBlur = 24;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 8;

        ctx.fillStyle = "#EDE3D2";
        ctx.beginPath();
        ctx.roundRect(width * 0.49, height * 0.06, width * 0.53, height * 0.44, 4);
        ctx.fill();

        ctx.fillStyle = "#F4ECE0";
        ctx.beginPath();
        ctx.roundRect(width * 0.49, height * 0.45, width * 0.31, height * 0.34, 4);
        ctx.fill();

        ctx.shadowColor = "transparent";
        ctx.strokeStyle = "rgba(160, 140, 114, 0.14)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(width * 0.49, height * 0.28);
        ctx.lineTo(width, height * 0.25);
        ctx.stroke();
        ctx.restore();

        drawStudioBook(
          ctx,
          width * 0.055,
          height * 0.21,
          150 * s,
          200 * s,
          -0.38,
          "#9C734B",
          "#7B5735",
        );
        drawStudioPen(ctx, width * 0.1, height * 0.38, 105 * s, -0.68, "#2C221E", "#C69C6D");
        drawStudioLaptop(
          ctx,
          width * 0.05,
          height * 0.83,
          220 * s,
          165 * s,
          0.56,
          false,
          "#B8845C",
          "#9A6945",
        );
        drawStudioLaptop(
          ctx,
          width * 0.94,
          height * 0.22,
          220 * s,
          170 * s,
          0.54,
          true,
          "#B8845C",
          "#9A6945",
        );
        drawStudioBook(
          ctx,
          width * 0.95,
          height * 0.84,
          155 * s,
          210 * s,
          -0.52,
          "#38322E",
          "#241F1C",
        );
        drawStudioPen(ctx, width * 0.86, height * 0.87, 108 * s, -2.18, "#2C221E", "#C69C6D");
      } else {
        // Dark Mode (Obsidian & Emerald Studio Desk)
        // 1. Subtle corner desk mats / fold creases (keeping center open & flat)
        ctx.save();
        ctx.fillStyle = "rgba(18, 26, 22, 0.65)";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
        ctx.lineWidth = 1;

        // Top-left corner mat
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(width * 0.17, 0);
        ctx.lineTo(width * 0.19, height * 0.4);
        ctx.lineTo(0, height * 0.52);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Bottom-left corner mat
        ctx.beginPath();
        ctx.moveTo(0, height * 0.58);
        ctx.lineTo(width * 0.2, height * 0.68);
        ctx.lineTo(width * 0.13, height);
        ctx.lineTo(0, height);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Top-right corner mat
        ctx.beginPath();
        ctx.moveTo(width * 0.84, 0);
        ctx.lineTo(width, 0);
        ctx.lineTo(width, height * 0.44);
        ctx.lineTo(width * 0.82, height * 0.34);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Bottom-right corner mat
        ctx.beginPath();
        ctx.moveTo(width * 0.72, height * 0.64);
        ctx.lineTo(width, height * 0.58);
        ctx.lineTo(width, height);
        ctx.lineTo(width * 0.74, height);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        // 2. Exact Emerald-Green Light Placement
        // Upper-right radial emerald glow behind the closed laptop
        const urGlow = ctx.createRadialGradient(
          width * 0.76,
          height * 0.25,
          12,
          width * 0.76,
          height * 0.25,
          Math.min(width, height) * 0.44,
        );
        urGlow.addColorStop(0, "rgba(0, 229, 61, 0.22)");
        urGlow.addColorStop(0.45, "rgba(10, 92, 43, 0.36)");
        urGlow.addColorStop(1, "rgba(5, 5, 5, 0)");
        ctx.fillStyle = urGlow;
        ctx.fillRect(0, 0, width, height);

        // Lower-left soft emerald glow + thin diagonal light streak between notebooks
        const llGlow = ctx.createRadialGradient(
          width * 0.24,
          height * 0.68,
          10,
          width * 0.24,
          height * 0.68,
          Math.min(width, height) * 0.36,
        );
        llGlow.addColorStop(0, "rgba(0, 229, 61, 0.16)");
        llGlow.addColorStop(0.5, "rgba(10, 92, 43, 0.28)");
        llGlow.addColorStop(1, "rgba(5, 5, 5, 0)");
        ctx.fillStyle = llGlow;
        ctx.fillRect(0, 0, width, height);

        ctx.save();
        const streakGrad = ctx.createLinearGradient(
          width * 0.08,
          height * 0.58,
          width * 0.44,
          height * 0.82,
        );
        streakGrad.addColorStop(0, "rgba(0, 229, 61, 0)");
        streakGrad.addColorStop(0.45, "rgba(0, 229, 61, 0.26)");
        streakGrad.addColorStop(1, "rgba(0, 229, 61, 0)");
        ctx.strokeStyle = streakGrad;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(width * 0.08, height * 0.58);
        ctx.lineTo(width * 0.44, height * 0.82);
        ctx.stroke();
        ctx.restore();

        // 3. Corner Objects in Matte Gray (#6E7275) & Metallic Silver (#8A8E91)
        // Top-Left: 1 closed matte-gray hardcover notebook + 1 metallic gray pen beneath
        drawStudioBook(
          ctx,
          width * 0.065,
          height * 0.22,
          130 * s,
          178 * s,
          -0.34,
          "#6E7275",
          "#565A5D",
          true,
        );
        drawStudioPen(ctx, width * 0.085, height * 0.39, 98 * s, -0.45, "#8A8E91", "#C4C8CA");

        // Bottom-Left: 1 closed matte-gray hardcover notebook + 1 metallic gray pen along right edge
        drawStudioBook(
          ctx,
          width * 0.068,
          height * 0.78,
          132 * s,
          180 * s,
          -0.44,
          "#6E7275",
          "#565A5D",
          true,
        );
        drawStudioPen(ctx, width * 0.145, height * 0.73, 96 * s, -1.9, "#8A8E91", "#C4C8CA");

        // Top-Right: 1 closed silver-gray laptop + 1 metallic gray pen below it
        drawStudioLaptop(
          ctx,
          width * 0.945,
          height * 0.25,
          200 * s,
          148 * s,
          0.62,
          false,
          "#9FA3A6",
          "#8A8E91",
        );
        drawStudioPen(ctx, width * 0.915, height * 0.4, 98 * s, 0.58, "#8A8E91", "#C4C8CA");

        // Bottom-Right: 1 open silver-gray laptop + 1 metallic gray pen on lower-left side
        drawStudioLaptop(
          ctx,
          width * 0.935,
          height * 0.73,
          210 * s,
          160 * s,
          0.62,
          true,
          "#9FA3A6",
          "#8A8E91",
        );
        drawStudioPen(ctx, width * 0.86, height * 0.84, 96 * s, 0.62, "#8A8E91", "#C4C8CA");
      }
    };

    drawBackdrop();
    window.addEventListener("resize", drawBackdrop);
    window.addEventListener("sc-theme-changed", drawBackdrop);

    return () => {
      window.removeEventListener("resize", drawBackdrop);
      window.removeEventListener("sc-theme-changed", drawBackdrop);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />
  );
}
