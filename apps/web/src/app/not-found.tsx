import { Compass, Home, LogIn, Users } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
  return (
    <section className="card stack sc-enter mx-auto my-8 max-w-[560px] items-center px-6 py-9 text-center sm:my-14 sm:px-9 sm:py-11">
      <div
        aria-hidden="true"
        className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)] shadow-sm"
      >
        <Compass className="h-8 w-8 opacity-85" />
      </div>

      <span className="badge inline-flex items-center px-3 py-1 text-[0.7rem] font-semibold uppercase tracking-[0.06em]">
        404 · Page Not Found
      </span>

      <div className="stack gap-1.5">
        <h1 className="page-title m-0 text-[1.5rem] tracking-[-0.025em] sm:text-[1.75rem]">
          Looks like you drifted off the map
        </h1>
        <p className="muted mx-auto m-0 max-w-[440px] text-[0.94rem] leading-relaxed">
          No worries — nothing is lost. Your classes, notes, and schedule are safe right where you
          left them. Let&apos;s get you back on track.
        </p>
      </div>

      <div className="row mt-1.5 flex-wrap items-center justify-center gap-2.5">
        <Link
          href="/"
          className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5"
        >
          <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Home</span>
        </Link>
        <Link
          href="/classes"
          className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-4"
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Classes</span>
        </Link>
        <Link
          href="/signin"
          className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-4"
        >
          <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Sign In</span>
        </Link>
      </div>

      <nav
        aria-label="Legal links"
        className="row mt-3 flex-wrap items-center justify-center gap-4 border-t border-[var(--border)] pt-4 text-[0.84rem]"
      >
        <Link href="/privacy" className="sc-text-btn min-h-9 inline-flex items-center">
          Privacy Policy
        </Link>
        <Link href="/terms" className="sc-text-btn min-h-9 inline-flex items-center">
          Terms of Service
        </Link>
      </nav>
    </section>
  );
}
