"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { fetchCurrentUser } from "../lib/api";
import { queryKeys } from "../lib/query-client";

const PUBLIC_FEATURES = [
  {
    title: "Classes & Chat",
    description:
      "Join your class with a code or QR to keep classmates, teachers, CR updates, and discussions in one workspace.",
  },
  {
    title: "Live Weekly Schedule",
    description:
      "Upload a timetable photo or combine joined classes into a conflict-free Monday–Saturday schedule.",
  },
  {
    title: "Notes Mind Map",
    description:
      "Browse subject-organized lecture notes and study resources with fast inline preview and downloads.",
  },
  {
    title: "Assignments & Alerts",
    description:
      "Track assignment deadlines, submit coursework, and receive timely class and exam notifications.",
  },
] as const;

function PublicHomeLanding() {
  return (
    <div className="stack" style={{ maxWidth: "960px", margin: "0 auto", gap: "1rem" }}>
      <section className="card sc-hero-card stack" style={{ gap: "1rem", padding: "1.75rem" }}>
        <div className="row" style={{ alignItems: "center", gap: "0.9rem", flexWrap: "wrap" }}>
          <img
            src="/images/campus-crest.png"
            alt="CampusArc logo"
            width={52}
            height={52}
            style={{ objectFit: "cover", borderRadius: "12px", flexShrink: 0 }}
          />
          <div style={{ minWidth: 0 }}>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.65rem" }}>
              CampusArc
            </h1>
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.92rem" }}>
              AI-Powered Academic Collaboration for Students, CRs, and Teachers
            </p>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: "0.96rem", lineHeight: 1.55 }}>
          CampusArc brings classes, live weekly schedules, subject notes, assignments, events, and
          role-safe AI study assistance into one unified campus workspace. Sign in with Google or
          email to access your academic hub—Google profile data (name, email, and profile picture)
          is used solely to authenticate your account and display your identity within your classes.
        </p>

        <div className="row" style={{ gap: "0.65rem", flexWrap: "wrap" }}>
          <Link href="/signin" className="btn sc-btn-primary">
            Sign In
          </Link>
          <Link href="/signin?mode=register" className="btn btn--secondary">
            Create Account
          </Link>
          <Link href="/explore" className="btn btn--secondary">
            Explore Interactive Guide
          </Link>
        </div>
      </section>

      <section
        aria-label="CampusArc core features"
        className="grid-2"
        style={{ gap: "0.85rem" }}
      >
        {PUBLIC_FEATURES.map((item) => (
          <article key={item.title} className="card stack" style={{ gap: "0.35rem" }}>
            <h2 className="card__title" style={{ margin: 0, fontSize: "1.02rem" }}>
              {item.title}
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.45 }}>
              {item.description}
            </p>
          </article>
        ))}
      </section>

      <footer
        className="card row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "0.75rem",
          padding: "0.85rem 1.25rem",
          fontSize: "0.84rem",
        }}
      >
        <span className="muted">© {new Date().getFullYear()} CampusArc</span>
        <nav aria-label="Legal and account links" className="row" style={{ gap: "1rem" }}>
          <Link href="/privacy" className="sc-text-btn">
            Privacy Policy
          </Link>
          <Link href="/terms" className="sc-text-btn">
            Terms of Service
          </Link>
          <Link href="/signin" className="sc-text-btn">
            Sign In
          </Link>
        </nav>
      </footer>
    </div>
  );
}

export default function HomePage() {
  const authQuery = useQuery({
    queryKey: queryKeys.authMe,
    queryFn: async (): Promise<AuthenticatedUser | null> => {
      const res = await fetchCurrentUser();
      if (res.ok) return res.data.user;
      if (res.error.code === "UNAUTHORIZED") return null;
      throw new Error(res.error.message);
    },
    staleTime: 6_000,
    retry: false,
  });

  const user = authQuery.data ?? null;
  const loading = authQuery.isPending;

  useEffect(() => {
    const onRoleSync = () => {
      void authQuery.refetch();
    };
    window.addEventListener("sc-role-synced", onRoleSync);
    window.addEventListener("sc-auth-changed", onRoleSync);
    return () => {
      window.removeEventListener("sc-role-synced", onRoleSync);
      window.removeEventListener("sc-auth-changed", onRoleSync);
    };
  }, [authQuery]);

  if (loading || user === null) {
    return <PublicHomeLanding />;
  }

  return <RoleHeroBanner role={user.role} userName={user.name} userId={user.id} />;
}
