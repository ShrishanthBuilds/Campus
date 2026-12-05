"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { AuthSignInPanel } from "../../components/AuthSignInPanel";
import { LoadingScreen } from "../../components/LoadingScreen";
import { LazySceneHost } from "../../components/three/LazySceneHost";
import { fetchCurrentUser } from "../../lib/api";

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
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    void fetchCurrentUser().then((res) => {
      if (!active) return;
      if (res.ok) {
        router.replace(safeNext(nextRaw));
        return;
      }
      setChecking(false);
    });
    return () => {
      active = false;
    };
  }, [router, nextRaw]);

  if (checking) {
    return <LoadingScreen message="Checking session..." />;
  }

  return (
    <div className="sc-fullpage-auth" style={{ position: "relative" }}>
      <LazySceneHost
        scene="signin"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 0,
          pointerEvents: "none",
          borderRadius: 0,
        }}
      />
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
              <div className="sc-brand-dot" aria-hidden="true">
                S
              </div>
              <div>
                <h1 className="card__title" style={{ margin: 0, fontSize: "1.35rem" }}>
                  SmartCampus AI
                </h1>
                <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                  Login or create your campus account
                </p>
              </div>
            </div>
            <Link href="/" className="sc-text-btn">
              Home
            </Link>
          </div>

          <AuthSignInPanel nextPath={nextRaw} />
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
