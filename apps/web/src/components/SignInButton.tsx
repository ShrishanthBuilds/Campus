"use client";

import { LogIn } from "lucide-react";
import Link from "next/link";

export function SignInButton({
  label = "Sign In",
  next,
  fullWidth = false,
  className = "",
}: {
  readonly label?: string;
  readonly next?: string;
  readonly fullWidth?: boolean;
  readonly className?: string;
}) {
  const href =
    next && next.startsWith("/") && !next.startsWith("//")
      ? `/signin?next=${encodeURIComponent(next)}`
      : "/signin";
  return (
    <Link
      href={href}
      className={`btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5 text-[0.94rem] font-semibold ${
        fullWidth ? "sc-btn-full" : ""
      } ${className}`.trim()}
    >
      <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
}
