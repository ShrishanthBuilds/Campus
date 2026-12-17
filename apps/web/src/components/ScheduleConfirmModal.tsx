"use client";

import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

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
  return (
    <Dialog open onOpenChange={(open) => (!open && !busy ? onCancel() : undefined)}>
      <DialogContent aria-label={title}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="card__title m-0">{title}</DialogTitle>
            {aiPowered ? <span className="badge badge--ok">{aiBadgeLabel}</span> : null}
          </div>
          <button
            type="button"
            className="btn btn--secondary min-h-10"
            disabled={busy}
            onClick={onCancel}
          >
            Close
          </button>
        </div>

        <DialogDescription className="muted m-0 text-sm">{summary}</DialogDescription>

        {conflicts.length > 0 && (
          <div className="list-item stack border-amber-500/45">
            <strong className="text-xs">Skipped overlapping slots ({conflicts.length})</strong>
            <div className="muted text-xs">{conflicts.slice(0, 5).join(" · ")}</div>
          </div>
        )}

        <div className="stack max-h-[260px] gap-1.5 overflow-y-auto">
          {items.length === 0 ? (
            <p className="muted m-0">
              No period entries detected. Try a clearer photo or add periods manually.
            </p>
          ) : (
            items.map((item, idx) => (
              <div
                key={`${item.day}-${item.timeSlot}-${idx}`}
                className="list-item flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 text-xs"
              >
                <div>
                  <strong>{item.title}</strong>
                  <div className="muted text-[0.76rem]">
                    {item.day} · {item.timeSlot}
                    {item.subtitle ? ` · ${item.subtitle}` : ""}
                  </div>
                </div>
                <span className="badge badge--pending">Ready</span>
              </div>
            ))
          )}
        </div>

        <div className="mt-1 flex justify-end gap-2">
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
      </DialogContent>
    </Dialog>
  );
}
