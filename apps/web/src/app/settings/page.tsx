"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import { fetchCurrentUser, logoutSession, setPreviewRole, type PreviewRole } from "../../lib/api";
import { triggerThemeWaveTransition } from "../../components/ThemeWaveTransition";

export default function SettingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<"dark" | "light">("dark");

  useEffect(() => {
    let active = true;
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem("sc_theme");
      const current = saved === "light" ? "light" : "dark";
      setTheme(current);
      document.documentElement.dataset.theme = current;
    }
    const sync = () => {
      void fetchCurrentUser().then((res) => {
        if (!active) return;
        setUser(res.ok ? res.data.user : null);
        setLoading(false);
      });
    };
    sync();
    window.addEventListener("sc-role-synced", sync);
    window.addEventListener("sc-auth-changed", sync);
    return () => {
      active = false;
      window.removeEventListener("sc-role-synced", sync);
      window.removeEventListener("sc-auth-changed", sync);
    };
  }, []);

  async function handleSignOut() {
    await logoutSession();
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("sc_pending_teacher_choice");
      sessionStorage.removeItem("sc_onboarding_deferred");
      sessionStorage.removeItem("sc_guest_demo");
      window.dispatchEvent(new CustomEvent("sc-auth-changed"));
    }
    router.replace("/signin");
  }

  if (loading) return <LoadingScreen message="Loading settings..." />;

  const receivedRequestedRole =
    user !== null &&
    (user.role === "admin" ||
      user.role === "hod" ||
      user.role === "cr" ||
      (user.role === "teacher" && user.teacherVerificationStatus === "approved"));

  return (
    <div className="stack">
      <section className="card stack">
        <h1 className="page-title" style={{ margin: 0 }}>
          Settings
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          {user?.role === "admin"
            ? "Manage API keys, AI providers, registration, and WhatsApp integration."
            : "Manage registration, role switching, sign out, and WhatsApp integration."}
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

          <section className="card stack" style={{ gridColumn: "1 / -1" }}>
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.75rem",
              }}
            >
              <div>
                <h2 className="card__title" style={{ margin: 0 }}>
                  Account, Role Switch &amp; Sign Out
                </h2>
                <p className="muted" style={{ margin: "0.2rem 0 0" }}>
                  Signed in as <strong>{user.name}</strong> ({user.role.toUpperCase()}). Switch
                  roles or sign out here.
                </p>
              </div>
              <button type="button" className="btn btn--danger" onClick={handleSignOut}>
                Sign out
              </button>
            </div>
            {user.id.startsWith("preview-") && (
              <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
                {(["admin", "hod", "teacher", "cr", "student"] as const).map(
                  (role: PreviewRole) => (
                    <button
                      key={role}
                      type="button"
                      className={`btn ${user.role === role ? "sc-btn-primary" : "btn--secondary"}`}
                      onClick={() => {
                        setPreviewRole(role);
                        window.dispatchEvent(new CustomEvent("sc-role-synced"));
                        window.dispatchEvent(new CustomEvent("sc-auth-changed"));
                      }}
                    >
                      {role === "hod"
                        ? "HOD"
                        : role === "cr"
                          ? "CR"
                          : role.charAt(0).toUpperCase() + role.slice(1)}
                    </button>
                  ),
                )}
              </div>
            )}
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

          <section className="card stack">
            <h2 className="card__title" style={{ margin: 0 }}>
              WhatsApp Linking &amp; Alerts
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              {user.whatsappAccount?.isVerified
                ? `Linked to ${user.whatsappAccount.phoneE164}`
                : "Link your WhatsApp number via OTP for timetable & reminder alerts."}
            </p>
            <div>
              <Link className="btn btn--secondary" href="/profile/whatsapp">
                Manage WhatsApp
              </Link>
            </div>
          </section>

          <section className="card stack" style={{ gridColumn: "1 / -1" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h2 className="card__title" style={{ margin: 0 }}>
                  Registration &amp; Role Requests
                </h2>
                <p className="muted" style={{ margin: "0.2rem 0 0" }}>
                  {receivedRequestedRole
                    ? `Your ${user.role.toUpperCase()} role has already been granted.`
                    : "Complete academic registration or submit a Teacher / HOD role request."}
                </p>
              </div>
              {receivedRequestedRole ? (
                <span className="badge badge--ok">Role Active ({user.role.toUpperCase()})</span>
              ) : (
                <Link className="btn sc-btn-primary" href="/onboarding">
                  Registration
                </Link>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
