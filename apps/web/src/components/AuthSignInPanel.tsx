"use client";

import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Compass,
  Eye,
  EyeOff,
  GraduationCap,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  forgotPasswordApi,
  loginWithPasswordApi,
  recordGuestVisit,
  registerWithPasswordApi,
  setPreviewRole,
} from "../lib/api";
import { GoogleSignInButton } from "./GoogleSignInButton";
import { PublicLegalFooter } from "./PublicLegalFooter";

type AuthMode = "login" | "signup" | "forgot";

function getSafeNextPath(raw: string | null): string | null {
  if (!raw) return null;
  if (!raw.startsWith("/") || raw.startsWith("//")) return null;
  if (raw.startsWith("/signin")) return null;
  return raw;
}

function formatOAuthErrorMessage(code: string | null | undefined): string | null {
  if (!code) return null;
  switch (code) {
    case "state_mismatch":
    case "expired":
      return "Your Google sign-in session expired or came from a different browser tab/host. Click 'Sign in with Google' below to try again.";
    case "access_denied":
      return "Google sign-in was cancelled. You can try again or use your email and password.";
    case "unverified_email":
      return "Your Google account email must be verified before signing in.";
    case "not_configured":
      return "Google sign-in is not configured on this server. Please use email and password.";
    case "invalid_request":
    case "provider_error":
    default:
      return "Google sign-in could not be completed. Please try again.";
  }
}

export function AuthSignInPanel({
  nextPath = null,
  oauthError = null,
  initialMode = "login",
}: {
  readonly nextPath?: string | null;
  readonly oauthError?: string | null;
  readonly initialMode?: "login" | "signup";
}) {
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [signupRole, setSignupRole] = useState<"student" | "teacher">("student");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(() => formatOAuthErrorMessage(oauthError));
  const [notice, setNotice] = useState<string | null>(null);

  function switchMode(next: AuthMode) {
    setMode(next);
    setError(null);
    setNotice(null);
  }

  function handleExploreWithoutSigningIn() {
    setPreviewRole(null);
    recordGuestVisit();
    if (typeof window !== "undefined") {
      sessionStorage.setItem("sc_guest_demo", "1");
    }
    router.push("/explore");
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    if (mode === "forgot") {
      const res = await forgotPasswordApi({ email });
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setNotice(res.data.message);
      return;
    }

    if (mode === "signup") {
      const res = await registerWithPasswordApi({ name, email, password, role: signupRole });
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      sessionStorage.removeItem("sc_guest_demo");
      sessionStorage.removeItem("sc_onboarding_deferred");
      const safeNext = getSafeNextPath(nextPath);
      window.location.assign(safeNext ?? "/onboarding");
      return;
    }

    const res = await loginWithPasswordApi({ email, password });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }

    sessionStorage.removeItem("sc_guest_demo");
    const safeNext = getSafeNextPath(nextPath);
    if (safeNext) {
      window.location.assign(safeNext);
      return;
    }
    if (res.data.needsOnboarding && !sessionStorage.getItem("sc_onboarding_deferred")) {
      window.location.assign("/onboarding");
      return;
    }
    window.location.assign("/");
  }

  return (
    <div className="sc-signin-box">
      {mode !== "forgot" ? (
        <div className="sc-segmented" role="tablist" aria-label="Authentication mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "login"}
            className={`sc-segmented__tab ${mode === "login" ? "is-active" : ""}`}
            onClick={() => switchMode("login")}
          >
            Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "signup"}
            className={`sc-segmented__tab ${mode === "signup" ? "is-active" : ""}`}
            onClick={() => switchMode("signup")}
          >
            Create Account
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <h2 className="card__title text-[1.08rem] font-semibold" style={{ margin: 0 }}>
            Reset password
          </h2>
          <button
            type="button"
            className="sc-text-btn inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[0.84rem] font-semibold transition-opacity hover:opacity-80"
            style={{ color: "var(--text)", whiteSpace: "nowrap", width: "fit-content" }}
            onClick={() => switchMode("login")}
          >
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Back to Login</span>
          </button>
        </div>
      )}

      <form className="stack sc-step-enter sc-credentials-box gap-3.5" key={mode} onSubmit={handleSubmit}>
        {mode === "signup" && (
          <>
            <label className="sc-field">
              <span className="sc-field__label">Full name</span>
              <input
                className="input sc-input sc-input--lg"
                type="text"
                required
                minLength={2}
                maxLength={120}
                autoComplete="name"
                placeholder="Enter your full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <div className="sc-field">
              <span className="sc-field__label">Account role (Student by default)</span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    { value: "student", label: "Student (Default)", icon: GraduationCap },
                    { value: "teacher", label: "Teacher", icon: BookOpen },
                  ] as const
                ).map((option) => {
                  const Icon = option.icon;
                  const active = signupRole === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={active}
                      className={`btn inline-flex min-h-11 items-center justify-center gap-2 ${
                        active ? "sc-btn-primary" : "btn--secondary"
                      }`}
                      onClick={() => setSignupRole(option.value)}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <label className="sc-field">
          <span className="sc-field__label">Email address</span>
          <input
            className="input sc-input sc-input--lg"
            type="email"
            required
            autoComplete="email"
            placeholder="you@college.edu"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>

        {mode !== "forgot" && (
          <div className="flex flex-col gap-1.5">
            <label className="sc-field">
              <span className="sc-field__label">Password</span>
              <div className="sc-password-wrap">
                <input
                  className="input sc-input sc-input--lg"
                  style={{ paddingRight: "5.25rem" }}
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={mode === "signup" ? 8 : 1}
                  maxLength={128}
                  autoComplete={mode === "signup" ? "new-password" : "current-password"}
                  placeholder={mode === "signup" ? "At least 8 characters" : "Enter your password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  className="sc-password-toggle inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold transition-opacity hover:opacity-80"
                  style={{ color: "var(--text)" }}
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{showPassword ? "Hide" : "Show"}</span>
                </button>
              </div>
            </label>

            {mode === "login" && (
              <div className="flex justify-end">
                <button
                  type="button"
                  className="sc-text-btn shrink-0 whitespace-nowrap rounded-md px-2 py-1 text-[0.83rem] font-semibold transition-opacity hover:opacity-80"
                  style={{ color: "var(--text-muted)", whiteSpace: "nowrap", width: "fit-content" }}
                  onClick={() => switchMode("forgot")}
                >
                  Forgot password?
                </button>
              </div>
            )}
          </div>
        )}

        {mode === "forgot" && (
          <p className="muted m-0 text-[0.86rem] leading-relaxed">
            We&apos;ll send an email with a <strong>Verify &amp; Reset Password</strong> button so
            you can reset your password in your browser.
          </p>
        )}

        {error && (
          <div className="sc-alert sc-alert--error" role="alert">
            {error}
          </div>
        )}
        {notice && (
          <div className="sc-alert sc-alert--success" role="status">
            {notice}
          </div>
        )}

        <button
          type="submit"
          aria-busy={submitting}
          className="btn sc-btn-primary sc-btn-full sc-btn-lg inline-flex min-h-11 items-center justify-center gap-2"
          disabled={submitting}
        >
          {submitting ? <span className="sc-btn-spinner" aria-hidden="true" /> : null}
          <span>
            {submitting
              ? mode === "forgot"
                ? "Sending email..."
                : mode === "signup"
                  ? "Creating account..."
                  : "Logging in..."
              : mode === "forgot"
                ? "Send verification email"
                : mode === "signup"
                  ? "Create Account"
                  : "Login"}
          </span>
          {!submitting ? <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
        </button>
      </form>

      <div className="sc-divider" role="separator">
        <span>or</span>
      </div>

      <GoogleSignInButton fullWidth nextPath={getSafeNextPath(nextPath)} />

      <button
        type="button"
        className="btn btn--secondary sc-btn-full sc-explore-btn inline-flex min-h-11 items-center justify-center gap-2"
        onClick={handleExploreWithoutSigningIn}
      >
        <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>Explore without signing in</span>
      </button>

      <PublicLegalFooter compact currentPath="/signin" />
    </div>
  );
}
