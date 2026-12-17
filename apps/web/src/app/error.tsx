"use client";

import { useEffect } from "react";

function isChunkLoadError(err: Error): boolean {
  const msg = `${err.name} ${err.message}`.toLowerCase();
  return (
    msg.includes("chunkloaderror") ||
    msg.includes("loading chunk") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed")
  );
}

export default function AppRouteError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (isChunkLoadError(error)) {
      try {
        if (!sessionStorage.getItem("sc_chunk_reload_attempted")) {
          sessionStorage.setItem("sc_chunk_reload_attempted", "1");
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
    }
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
