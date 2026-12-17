"use client";

import { RouteErrorCard } from "../../components/RouteErrorCard";

export default function Error({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  return <RouteErrorCard error={error} reset={reset} />;
}
