"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  readonly error: Error & { digest?: string };
  readonly reset: () => void;
}) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const msg = `${error.name} ${error.message}`.toLowerCase();
    if (msg.includes("chunkloaderror") || msg.includes("loading chunk")) {
      try {
        if (!sessionStorage.getItem("sc_global_reload_attempted")) {
          sessionStorage.setItem("sc_global_reload_attempted", "1");
          window.location.reload();
        }
      } catch {
        // Ignore storage errors
      }
    }
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          fontFamily: "system-ui, sans-serif",
          background: "#0f172a",
          color: "#f8fafc",
          padding: "1.5rem",
        }}
      >
        <div
          style={{
            maxWidth: "460px",
            width: "100%",
            padding: "1.5rem",
            borderRadius: "16px",
            background: "rgba(30, 41, 59, 0.9)",
            border: "1px solid rgba(148, 163, 184, 0.25)",
          }}
        >
          <h1 style={{ marginTop: 0, fontSize: "1.25rem" }}>CampusArc needs a quick refresh</h1>
          <p style={{ opacity: 0.85, fontSize: "0.92rem" }}>
            A new version of CampusArc was built or updated. Click Reload to load the latest files.
          </p>
          <div style={{ display: "flex", gap: "0.6rem" }}>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: "0.55rem 1.1rem",
                borderRadius: "999px",
                border: "none",
                background: "#14b8a6",
                color: "#042f2e",
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Reload
            </button>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: "0.55rem 1.1rem",
                borderRadius: "999px",
                border: "1px solid rgba(148, 163, 184, 0.4)",
                background: "transparent",
                color: "#f8fafc",
                cursor: "pointer",
              }}
            >
              Retry
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
