"use client";

import { useEffect } from "react";
import {
  markErrorBoundaryMounted,
  tryOneShotChunkReload,
  unmarkErrorBoundaryMounted,
} from "../lib/chunk-recovery";

export default function AppRouteError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    markErrorBoundaryMounted();
    tryOneShotChunkReload("sc_chunk_reload_attempted", error);
    return () => {
      unmarkErrorBoundaryMounted();
    };
  }, [error]);

  return (
    <section className="card stack" style={{ maxWidth: "520px", margin: "2rem auto" }}>
      <h1 className="card__title" style={{ margin: 0 }}>
        Something went wrong
      </h1>
      <p className="muted" style={{ margin: 0 }}>
        {error.message || "An unexpected error occurred while loading this page."}
      </p>
      <div className="row" style={{ gap: "0.5rem" }}>
        <button type="button" className="btn sc-btn-primary" onClick={() => reset()}>
          Try Again
        </button>
        <button
          type="button"
          className="btn btn--secondary"
          onClick={() => window.location.reload()}
        >
          Reload Page
        </button>
      </div>
    </section>
  );
}
