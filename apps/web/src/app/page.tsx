"use client";

import { useQuery } from "@tanstack/react-query";
import {
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  LogIn,
  Network,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { PublicLegalFooter } from "../components/PublicLegalFooter";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { fetchCurrentUser } from "../lib/api";
import { queryKeys } from "../lib/query-client";

const PUBLIC_FEATURES = [
  {
    icon: Users,
    title: "Classes & Chat",
    description:
      "Join your class with a code or QR to keep classmates, teachers, CR updates, and discussions in one workspace.",
  },
  {
    icon: CalendarClock,
    title: "Live Weekly Schedule",
    description:
      "Upload a timetable photo or combine joined classes into a conflict-free Monday–Saturday schedule.",
  },
  {
    icon: Network,
    title: "Notes Mind Map",
    description:
      "Browse subject-organized lecture notes and study resources with fast inline preview and downloads.",
  },
  {
    icon: ClipboardCheck,
    title: "Assignments & Alerts",
    description:
      "Track assignment deadlines, submit coursework, and receive timely class and exam notifications.",
  },
] as const;

const LANDING_HIGHLIGHTS = [
  "Role-safe AI study assistance",
  "Conflict-free weekly scheduling",
  "Google & email authentication",
] as const;

function PublicHomeLanding() {
  return (
    <div
      className="mx-auto flex w-full max-w-[960px] flex-col pb-24 sm:pb-28"
      style={{ gap: "0.85rem" }}
    >
      <section
        className="card sc-hero-card sc-enter flex flex-col gap-3.5"
        style={{ padding: "1.35rem 1.75rem" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3.5">
            <img
              src="/images/campus-crest.png"
              alt="CampusArc logo"
              width={56}
              height={56}
              className="h-14 w-14 shrink-0 rounded-2xl object-cover shadow-md ring-1 ring-[var(--border)]"
            />
            <div className="min-w-0">
              <h1 className="page-title m-0 text-[1.7rem] font-extrabold leading-tight tracking-[-0.025em] sm:text-[2.05rem]">
                CampusArc
              </h1>
              <p className="muted m-0 mt-0.5 text-[0.88rem] leading-snug sm:text-[0.93rem]">
                AI-Powered Academic Collaboration for Students, CRs, and Teachers
              </p>
            </div>
          </div>
          <span className="badge badge--ok inline-flex shrink-0 items-center gap-1.5 text-[0.72rem] font-semibold tracking-[0.03em]">
            Academic Hub
          </span>
        </div>

        <p className="m-0 max-w-[68ch] text-[0.93rem] leading-[1.58] sm:text-[0.95rem]">
          CampusArc brings classes, live weekly schedules, subject notes, assignments, events, and
          role-safe AI study assistance into one unified campus workspace. Sign in with Google or
          email to access your academic hub—Google profile data (name, email, and profile picture)
          is used solely to authenticate your account and display your identity within your classes.
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            href="/signin"
            className="btn sc-btn-primary inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 text-[0.94rem] sm:w-auto"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign In</span>
          </Link>
          <Link
            href="/signin?mode=register"
            className="btn btn--secondary inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 text-[0.94rem] sm:w-auto"
          >
            <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Create Account</span>
          </Link>
          <Link
            href="/explore"
            className="btn btn--secondary inline-flex min-h-11 w-full items-center justify-center gap-2 px-5 text-[0.94rem] sm:w-auto"
          >
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Explore Interactive Guide</span>
          </Link>
        </div>

        <div
          className="flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-[var(--border)] pt-3"
          aria-label="Key capabilities"
        >
          {LANDING_HIGHLIGHTS.map((highlight) => (
            <span
              key={highlight}
              className="muted inline-flex items-center gap-1.5 text-[0.81rem] font-medium"
            >
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 opacity-85" aria-hidden="true" />
              <span>{highlight}</span>
            </span>
          ))}
        </div>
      </section>

      <section
        aria-label="CampusArc core features"
        className="sc-feature-grid"
        style={{ marginTop: 0 }}
      >
        {PUBLIC_FEATURES.map((item, idx) => {
          const Icon = item.icon;
          const delayClass =
            idx === 0 ? "sc-enter--d1" : idx === 1 ? "sc-enter--d2" : "sc-enter--d3";
          return (
            <article
              key={item.title}
              className={`card sc-hover-lift sc-enter ${delayClass} flex flex-col gap-2`}
              style={{
                padding: "1rem 1.25rem",
                ...(idx === 3 ? { animationDelay: "230ms" } : {}),
              }}
            >
              <div className="flex items-center gap-3">
                <span
                  aria-hidden="true"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]"
                >
                  <Icon className="h-[17px] w-[17px]" strokeWidth={1.9} />
                </span>
                <h2
                  className="card__title text-[1.01rem] font-semibold leading-snug"
                  style={{ margin: 0 }}
                >
                  {item.title}
                </h2>
              </div>
              <p className="muted m-0 text-[0.87rem] leading-[1.5]">{item.description}</p>
            </article>
          );
        })}
      </section>

      <div
        className="card sc-enter sc-enter--d3"
        style={{ padding: "0.65rem 1.25rem" }}
      >
        <PublicLegalFooter currentPath="/" className="!m-0 !border-t-0 !pt-0" />
      </div>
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
  const { refetch } = authQuery;

  useEffect(() => {
    const onRoleSync = () => {
      void refetch();
    };
    window.addEventListener("sc-role-synced", onRoleSync);
    window.addEventListener("sc-auth-changed", onRoleSync);
    return () => {
      window.removeEventListener("sc-role-synced", onRoleSync);
      window.removeEventListener("sc-auth-changed", onRoleSync);
    };
  }, [refetch]);

  if (loading || user === null) {
    return <PublicHomeLanding />;
  }

  return <RoleHeroBanner role={user.role} userName={user.name} userId={user.id} />;
}
