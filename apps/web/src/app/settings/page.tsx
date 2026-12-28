"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import { fetchCurrentUser } from "../../lib/api";
import { queryKeys } from "../../lib/query-client";
import { triggerThemeWaveTransition } from "../../components/ThemeWaveTransition";

export default function SettingsPage() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");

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
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("sc_theme");
      const current = saved === "light" ? "light" : "dark";
      setTheme(current);
      document.documentElement.dataset.theme = current;
    }
    const sync = () => {
      void refetch();
    };
    window.addEventListener("sc-role-synced", sync);
    window.addEventListener("sc-auth-changed", sync);
    return () => {
      window.removeEventListener("sc-role-synced", sync);
      window.removeEventListener("sc-auth-changed", sync);
    };
  }, [refetch]);

  if (loading) return <LoadingScreen message="Loading settings..." />;

  return (
    <div className="stack">
      <section className="card stack">
        <h1 className="page-title" style={{ margin: 0 }}>
          Settings
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          {user?.role === "admin"
            ? "Manage appearance, API keys, and AI providers."
            : "Manage appearance settings."}
        </p>
      </section>

      {!user ? (
        <section className="card stack">
          <h2 className="card__title" style={{ margin: 0 }}>
            Account &amp; Registration
          </h2>
          <p className="muted" style={{ margin: 0 }}>
            Sign in to manage your account settings and registration.
          </p>
          <div>
            <SignInButton next="/settings" label="Sign In to Continue" />
          </div>
        </section>
      ) : (
        <div className="grid-2">
          <section className="card stack">
            <h2 className="card__title" style={{ margin: 0 }}>
              Appearance (Dark &amp; Light Mode)
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              Switch between Dark Mode and the iridescent Pearl-White Light Mode.
            </p>
            <div className="row" style={{ gap: "0.6rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`btn ${theme === "dark" ? "sc-btn-primary" : "btn--secondary"}`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX || rect.left + rect.width * 0.5;
                  const y = e.clientY || rect.top + rect.height * 0.5;
                  triggerThemeWaveTransition("dark", x, y, () => {
                    setTheme("dark");
                    document.documentElement.dataset.theme = "dark";
                    window.localStorage.setItem("sc_theme", "dark");
                    window.dispatchEvent(new CustomEvent("sc-theme-changed"));
                  });
                }}
              >
                Dark Mode
              </button>
              <button
                type="button"
                className={`btn ${theme === "light" ? "sc-btn-primary" : "btn--secondary"}`}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX || rect.left + rect.width * 0.5;
                  const y = e.clientY || rect.top + rect.height * 0.5;
                  triggerThemeWaveTransition("light", x, y, () => {
                    setTheme("light");
                    document.documentElement.dataset.theme = "light";
                    window.localStorage.setItem("sc_theme", "light");
                    window.dispatchEvent(new CustomEvent("sc-theme-changed"));
                  });
                }}
              >
                Light Mode
              </button>
            </div>
          </section>

          {user.role === "admin" && (
            <section className="card stack">
              <h2 className="card__title" style={{ margin: 0 }}>
                API Keys &amp; AI Providers
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                Add, rotate, and manage AI provider API keys and model routing for SmartCampus AI.
              </p>
              <div>
                <Link className="btn sc-btn-primary" href="/admin/settings/ai">
                  Manage API Keys &amp; AI
                </Link>
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
