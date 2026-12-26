export function LoadingScreen({
  message = "Taking a breath — preparing your Campus workspace…",
  subtitle = "Everything's saved safely.",
}: {
  readonly message?: string;
  readonly subtitle?: string;
}) {
  return (
    <div className="sc-loading-stage sc-enter" role="status" aria-live="polite" aria-busy="true">
      <div className="sc-loading-card">
        <div className="sc-load-aurora" aria-hidden="true" />

        <div className="sc-load-top">
          <div className="sc-orbit-wrap" aria-hidden="true">
            <span className="sc-orbit-ring" />
            <span className="sc-orbit-ring sc-orbit-ring--inner" />
            <img
              src="/images/campus-crest.png"
              alt=""
              width={40}
              height={40}
              className="sc-load-crest"
            />
          </div>

          <div className="sc-load-copy">
            <div className="sc-load-brand-row">
              <span className="sc-loading-title">Campus</span>
              <span className="sc-load-badge">Syncing</span>
            </div>
            <p className="sc-load-subtitle whitespace-normal leading-snug">{message}</p>
          </div>
        </div>

        <div className="sc-load-track" aria-hidden="true">
          <span className="sc-load-beam" />
        </div>

        <div className="sc-load-bento" aria-hidden="true">
          <div className="sc-load-tile">
            <span className="sc-skeleton sc-skeleton--short" />
            <span className="sc-skeleton sc-skeleton--line" />
          </div>
          <div className="sc-load-tile">
            <span className="sc-skeleton sc-skeleton--title" />
            <span className="sc-skeleton sc-skeleton--line" />
          </div>
          <div className="sc-load-tile">
            <span className="sc-skeleton sc-skeleton--short" />
            <span className="sc-skeleton sc-skeleton--line" />
          </div>
        </div>

        {subtitle ? (
          <p className="muted relative z-[1] m-0 flex items-center justify-center gap-2 text-center text-[0.78rem]">
            <span
              aria-hidden="true"
              className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500/80 motion-safe:animate-pulse"
            />
            <span>{subtitle}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
