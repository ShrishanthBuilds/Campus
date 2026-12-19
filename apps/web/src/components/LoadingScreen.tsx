export function LoadingScreen({
  message = "Preparing your Campus workspace…",
}: {
  readonly message?: string;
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
            <p className="sc-load-subtitle">{message}</p>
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
      </div>
    </div>
  );
}
