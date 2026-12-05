"use client";

import Link from "next/link";

export function SignInButton({
  label = "Sign In",
  next,
}: {
  readonly label?: string;
  readonly next?: string;
}) {
  const href =
    next && next.startsWith("/") && !next.startsWith("//")
      ? `/signin?next=${encodeURIComponent(next)}`
      : "/signin";
  return (
    <Link href={href} className="btn sc-btn-primary">
      {label}
    </Link>
  );
}
