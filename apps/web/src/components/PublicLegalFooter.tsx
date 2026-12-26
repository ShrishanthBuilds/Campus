import Link from "next/link";

export type PublicLegalPath = "/" | "/privacy" | "/terms" | "/signin";

const LEGAL_LINKS: ReadonlyArray<{ readonly href: PublicLegalPath; readonly label: string }> = [
  { href: "/", label: "Home" },
  { href: "/privacy", label: "Privacy Policy" },
  { href: "/terms", label: "Terms of Service" },
  { href: "/signin", label: "Sign In" },
];

export function PublicLegalFooter({
  compact = false,
  currentPath,
  className = "",
}: {
  readonly compact?: boolean;
  readonly currentPath?: PublicLegalPath;
  readonly className?: string;
}) {
  return (
    <footer
      aria-label="CampusArc legal and navigation links"
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border)] ${
        compact ? "mt-1 pt-2.5 text-[0.76rem]" : "mt-6 pt-4 text-[0.84rem]"
      } ${className}`.trim()}
      style={{ color: "var(--text-muted)" }}
    >
      <span className="font-medium opacity-90">CampusArc · Academic Collaboration</span>
      <nav
        aria-label="Legal navigation"
        className={`flex flex-wrap items-center ${compact ? "gap-x-1 gap-y-1" : "gap-x-2 gap-y-1"}`}
      >
        {LEGAL_LINKS.map((item) => {
          const isCurrent = currentPath === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isCurrent ? "page" : undefined}
              className={`inline-flex min-h-7 items-center rounded-md px-2 py-0.5 no-underline transition-opacity duration-150 hover:underline hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                isCurrent ? "font-semibold opacity-100" : "font-medium opacity-85"
              }`}
              style={{ color: isCurrent ? "var(--text)" : "var(--text-muted)" }}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </footer>
  );
}
