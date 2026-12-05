"use client";

import type { CSSProperties, ReactNode } from "react";
import { useTilt } from "../lib/useTilt";

export interface TiltCardProps {
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly maxTilt?: number;
  readonly floatIdle?: boolean;
  readonly children: ReactNode;
}

export function TiltCard({
  className = "",
  style,
  maxTilt = 8,
  floatIdle = false,
  children,
}: TiltCardProps) {
  const ref = useTilt<HTMLDivElement>(maxTilt);
  return (
    <div
      ref={ref}
      className={`sc-tilt ${floatIdle ? "sc-float-idle" : ""} ${className}`.trim()}
      style={style}
    >
      {children}
    </div>
  );
}
