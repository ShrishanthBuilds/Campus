import * as React from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card", className)} {...props} />;
}

export function Badge({
  className,
  tone = "ok",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  readonly tone?: "ok" | "pending" | "warn" | "danger";
}) {
  return <span className={cn("badge", `badge--${tone}`, className)} {...props} />;
}
