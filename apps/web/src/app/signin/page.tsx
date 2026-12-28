"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { AuthSignInPanel } from "../../components/AuthSignInPanel";
import { CosmicDotCanvas } from "../../components/CosmicDotCanvas";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SplashIntro } from "../../components/SplashIntro";
import { fetchCurrentUser } from "../../lib/api";
import { queryKeys } from "../../lib/query-client";

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/signin")) {
    return "/";
  }
  return raw;
}

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextRaw = searchParams.get("next");
  const oauthError = searchParams.get("oauthError");
  const modeParam = searchParams.get("mode");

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

  useEffect(() => {
    if (authQuery.data) {
      router.replace(safeNext(nextRaw));
    }
  }, [authQuery.data, router, nextRaw]);

  return (
    <div className="sc-fullpage-auth" style={{ position: "relative" }}>
      <div className="sc-global-cosmic-bg" aria-hidden="true">
        <CosmicDotCanvas count={260} className="sc-global-cosmic-bg__scene" />
      </div>
      <SplashIntro />
      <div className="sc-fullpage-auth__inner" style={{ position: "relative", zIndex: 1 }}>
        <section
          className="card sc-auth-card sc-enter sc-hover-lift"
          style={{ padding: "1.75rem" }}
        >
          <div
            className="row"
            style={{ justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}
          >
            <div className="sc-auth-brand">
              <img
                src="/images/campus-crest.png"
                alt="CampusArc logo"
                width={44}
                height={44}
                style={{ objectFit: "cover", borderRadius: "10px", flexShrink: 0 }}
              />
              <div>
                <h1 className="card__title" style={{ margin: 0, fontSize: "1.35rem" }}>
                  CampusArc
                </h1>
                <p
                  className="muted"
                  style={{ margin: 0, fontSize: "0.82rem", letterSpacing: "0.04em" }}
                >
                  AI-POWERED COLLABORATION
                </p>
              </div>
            </div>
            <Link href="/" className="sc-text-btn">
              Home
            </Link>
          </div>

          <AuthSignInPanel
            nextPath={nextRaw}
            oauthError={oauthError}
            initialMode={modeParam === "register" ? "signup" : "login"}
          />
        </section>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<LoadingScreen message="Loading sign in..." />}>
      <SignInContent />
    </Suspense>
  );
}
