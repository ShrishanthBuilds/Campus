"use client";

import AppRouteError from "../app/error";

export function RouteErrorCard({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return <AppRouteError error={error} reset={reset} />;
}
