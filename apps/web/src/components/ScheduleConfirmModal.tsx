"use client";

import { createPortal } from "react-dom";

export interface ScheduleConfirmItem {
  readonly day: string;
  readonly timeSlot: string;
  readonly title: string;
  readonly subtitle?: string | null;
}

export function ScheduleConfirmModal({
  title = "Apply this schedule?",
  summary,
  aiPowered,
  aiBadgeLabel = "AI Arranged",
  items,
  conflicts = [],
  confirmLabel = "Apply Schedule",
  busy = false,
  onCancel,
  onConfirm,
}: {
  readonly title?: string;
  readonly summary: string;
  readonly aiPowered?: boolean;
  readonly aiBadgeLabel?: string;
  readonly items: readonly ScheduleConfirmItem[];
  readonly conflicts?: readonly string[];
  readonly confirmLabel?: string;
  readonly busy?: boolean;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}) {
  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 8, 22, 0.82)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 10000,
      }}
    >
      <div
        className="card stack sc-enter"
        style={{ width: "min(540px, 100%)", maxHeight: "86vh", overflowY: "auto", gap: "12px" }}
      >
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center", gap: "8px" }}
        >
          <div className="row" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <h2 className="card__title" style={{ margin: 0 }}>
              {title}
            </h2>
            {aiPowered ? <span className="badge badge--ok">{aiBadgeLabel}</span> : null}
          </div>
          <button type="button" className="btn btn--secondary" disabled={busy} onClick={onCancel}>
            Close
          </button>
        </div>

        <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
          {summary}
        </p>

        {conflicts.length > 0 && (
          <div className="list-item stack" style={{ borderColor: "rgba(245, 158, 11, 0.45)" }}>
            <strong style={{ fontSize: "0.82rem" }}>
              Skipped overlapping slots ({conflicts.length})
            </strong>
            <div className="muted" style={{ fontSize: "0.78rem" }}>
              {conflicts.slice(0, 5).join(" · ")}
            </div>
          </div>
        )}

        <div className="stack" style={{ gap: "6px", maxHeight: "260px", overflowY: "auto" }}>
          {items.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              No period entries detected. Try a clearer photo or add periods manually.
            </p>
          ) : (
            items.map((item, idx) => (
              <div
                key={`${item.day}-${item.timeSlot}-${idx}`}
                className="list-item row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "8px" }}
              >
                <div>
                  <strong style={{ fontSize: "0.86rem" }}>{item.title}</strong>
                  <div className="muted" style={{ fontSize: "0.78rem" }}>
                    {item.day} · {item.timeSlot}
                    {item.subtitle ? ` · ${item.subtitle}` : ""}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
          <button type="button" className="btn btn--secondary" disabled={busy} onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn sc-btn-primary"
            disabled={busy || items.length === 0}
            onClick={onConfirm}
          >
            {busy ? "Applying…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
