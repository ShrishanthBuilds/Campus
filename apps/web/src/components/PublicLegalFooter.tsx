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
      className={className}
      style={{
        borderTop: "1px solid var(--border)",
        paddingTop: compact ? "0.5rem" : "1rem",
        marginTop: compact ? "0.25rem" : "1.5rem",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.5rem 1rem",
        fontSize: compact ? "0.75rem" : "0.84rem",
        color: "var(--text-muted)",
      }}
    >
      <span style={{ opacity: 0.9 }}>CampusArc · Academic Collaboration</span>
      <nav
        aria-label="Legal navigation"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: compact ? "0.45rem 0.75rem" : "0.5rem 1rem",
        }}
      >
        {LEGAL_LINKS.map((item) => {
          const isCurrent = currentPath === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isCurrent ? "page" : undefined}
              style={{
                color: isCurrent ? "var(--text)" : "var(--text-muted)",
                fontWeight: isCurrent ? 600 : 500,
                textDecoration: "none",
              }}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
    </footer>
  );
}
