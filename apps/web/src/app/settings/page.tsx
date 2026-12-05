"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import { fetchCurrentUser } from "../../lib/api";
import {
  getPerfPreference,
  getPerfTier,
  getThemePreference,
  onTierChange,
  setPerfPreference,
  setThemePreference,
  type PerfPreference,
  type PerfTier,
  type ThemePreference,
} from "../../lib/perf-tier";

const PERF_OPTIONS: readonly { value: PerfPreference; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "high", label: "Full" },
  { value: "mid", label: "Balanced" },
  { value: "low", label: "Lite" },
];

const THEME_OPTIONS: readonly { value: ThemePreference; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

export default function SettingsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [perfPref, setPerfPref] = useState<PerfPreference>("auto");
  const [effectiveTier, setEffectiveTier] = useState<PerfTier>("mid");
  const [themePref, setThemePref] = useState<ThemePreference>("auto");

  useEffect(() => {
    setPerfPref(getPerfPreference());
    setEffectiveTier(getPerfTier());
    setThemePref(getThemePreference());
    const unsub = onTierChange((tier) => setEffectiveTier(tier));

    let active = true;
    void fetchCurrentUser().then((res) => {
      if (!active) return;
      setUser(res.ok ? res.data.user : null);
      setLoading(false);
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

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
          Manage visual effects, theme, profile, registration, and WhatsApp integration.
        </p>
      </section>

      <section className="card stack">
        <h2 className="card__title" style={{ margin: 0 }}>
          Appearance &amp; Visual Effects
        </h2>
        <div className="grid-2">
          <div className="stack" style={{ gap: "0.4rem" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <strong>Visual effects</strong>
              <span className="badge badge--ok">Active: {effectiveTier.toUpperCase()}</span>
            </div>
            <div
              className="sc-segmented"
              role="group"
              aria-label="Visual effects"
              style={{ gridTemplateColumns: `repeat(${PERF_OPTIONS.length}, minmax(0, 1fr))` }}
            >
              {PERF_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`sc-segmented__tab${perfPref === opt.value ? " is-active" : ""}`}
                  aria-pressed={perfPref === opt.value}
                  onClick={() => {
                    setPerfPreference(opt.value);
                    setPerfPref(opt.value);
                    setEffectiveTier(getPerfTier());
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="stack" style={{ gap: "0.4rem" }}>
            <strong>Dark mode</strong>
            <div
              className="sc-segmented"
              role="group"
              aria-label="Dark mode"
              style={{ gridTemplateColumns: `repeat(${THEME_OPTIONS.length}, minmax(0, 1fr))` }}
            >
              {THEME_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`sc-segmented__tab${themePref === opt.value ? " is-active" : ""}`}
                  aria-pressed={themePref === opt.value}
                  onClick={() => {
                    setThemePreference(opt.value);
                    setThemePref(opt.value);
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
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
              Profile &amp; Privacy
            </h2>
            <p className="muted" style={{ margin: 0 }}>
              Edit your display name, avatar/logo, tag, description, GitHub &amp; LinkedIn links,
              and public/private visibility.
            </p>
            <div>
              <Link className="btn sc-btn-primary" href="/profile">
                Open Profile Editor
              </Link>
            </div>
          </section>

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
