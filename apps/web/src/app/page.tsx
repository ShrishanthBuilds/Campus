"use client";

import { useQuery } from "@tanstack/react-query";
import { LogIn, UserPlus } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { PublicLegalFooter } from "../components/PublicLegalFooter";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { fetchCurrentUser } from "../lib/api";
import { queryKeys } from "../lib/query-client";

function PublicHomeLanding() {
  return (
    <div className="mx-auto flex min-h-[calc(100dvh-13rem)] w-full max-w-[560px] flex-col items-center justify-center gap-4 pb-24 pt-6 sm:pb-28">
      <section className="card sc-hero-card sc-enter flex w-full flex-col items-center gap-5 px-7 py-9 text-center sm:px-10 sm:py-11">
        <img
          src="/images/campus-crest.png"
          alt="CampusArc logo"
          width={68}
          height={68}
          className="h-[68px] w-[68px] rounded-2xl object-cover shadow-md ring-1 ring-[var(--border)]"
        />
        <div className="flex flex-col items-center gap-1.5">
          <h1 className="page-title m-0 text-[2rem] font-extrabold leading-tight tracking-[-0.03em] sm:text-[2.35rem]">
            CampusArc
          </h1>
          <p className="muted m-0 text-[0.95rem] leading-snug">
            Your college workspace, simplified.
          </p>
        </div>

        <div className="flex w-full flex-col items-stretch justify-center gap-2.5 sm:w-auto sm:flex-row sm:items-center">
          <Link
            href="/signin"
            className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-6 text-[0.94rem]"
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign In</span>
          </Link>
          <Link
            href="/signin?mode=register"
            className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-2 px-6 text-[0.94rem]"
          >
            <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Create Account</span>
          </Link>
        </div>

        <PublicLegalFooter
          compact
          currentPath="/"
          className="w-full justify-center pt-4"
        />
      </section>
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
