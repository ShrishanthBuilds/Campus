import Link from "next/link";

export default function NotFound() {
  return (
    <section
      className="card stack"
      style={{ maxWidth: "560px", margin: "2.5rem auto", padding: "1.75rem" }}
    >
      <span className="badge" style={{ width: "fit-content" }}>
        404
      </span>
      <h1 className="page-title" style={{ margin: 0 }}>
        Page not found
      </h1>
      <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
        The page you&apos;re looking for doesn&apos;t exist or may have moved in CampusArc.
      </p>
      <div className="row" style={{ gap: "0.6rem", flexWrap: "wrap", marginTop: "0.25rem" }}>
        <Link href="/" className="btn sc-btn-primary">
          Home
        </Link>
        <Link href="/signin" className="btn btn--secondary">
          Sign In
        </Link>
      </div>
      <nav
        aria-label="Legal links"
        className="row"
        style={{ gap: "1rem", fontSize: "0.84rem", marginTop: "0.5rem" }}
      >
        <Link href="/privacy" className="sc-text-btn">
          Privacy Policy
        </Link>
        <Link href="/terms" className="sc-text-btn">
          Terms of Service
        </Link>
      </nav>
    </section>
  );
}
