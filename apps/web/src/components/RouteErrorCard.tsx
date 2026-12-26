"use client";

import { ArrowLeft, LifeBuoy, RefreshCw } from "lucide-react";
import Link from "next/link";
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

export function RouteErrorCard({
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

  const isChunk = isChunkLoadError(error);

  return (
    <section
      className="card stack sc-enter mx-auto my-8 max-w-[540px] items-center px-6 py-8 text-center sm:my-12 sm:px-8 sm:py-10"
      role="alert"
      aria-live="assertive"
    >
      <div
        aria-hidden="true"
        className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)] shadow-sm"
      >
        <LifeBuoy className="h-7 w-7 opacity-85" />
      </div>

      <span className="badge badge--pending inline-flex items-center px-3 py-1 text-[0.7rem] font-semibold uppercase tracking-[0.05em]">
        {isChunk ? "Quick Refresh Needed" : "Temporary Hiccup"}
      </span>

      <div className="stack gap-1.5">
        <h1 className="page-title m-0 text-[1.4rem] tracking-[-0.02em] sm:text-[1.6rem]">
          Let&apos;s get you back on track
        </h1>
        <p className="muted mx-auto m-0 max-w-[420px] text-[0.92rem] leading-relaxed">
          {isChunk
            ? "A fresh version of CampusArc just rolled out. Everything's saved safely — refresh once to pick up right where you left off."
            : "Taking a breath — everything you've saved is safe. Give this view a quick retry, or head back to your workspace."}
        </p>
      </div>

      <div className="row mt-1 flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5"
          onClick={() => reset()}
        >
          <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Try Again</span>
        </button>
        <button
          type="button"
          className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-4"
          onClick={() => window.location.reload()}
        >
          <span>Reload Page</span>
        </button>
        <Link
          href="/"
          className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-1.5 px-4"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Home</span>
        </Link>
      </div>

      {(error.message || error.digest) && (
        <details className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2.5 text-left text-xs">
          <summary className="muted cursor-pointer select-none font-medium">
            Technical details
          </summary>
          <p className="muted mt-2 mb-0 break-words font-mono text-[0.76rem] leading-relaxed">
            {error.message || "Unexpected error while loading this view."}
            {error.digest ? ` (Ref: ${error.digest})` : ""}
          </p>
        </details>
      )}
    </section>
  );
}
