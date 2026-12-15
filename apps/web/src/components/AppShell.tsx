"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  fetchNotificationPreferences,
  fetchNotifications,
  logoutSession,
  recordGuestVisit,
  updateNotificationPreferences,
} from "../lib/api";
import { CosmicDotCanvas } from "./CosmicDotCanvas";
import { LiquidGlassBottomNav } from "./LiquidGlassBottomNav";
import { SplashIntro } from "./SplashIntro";
import { ThemeWaveTransition } from "./ThemeWaveTransition";

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly badge?: number;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pendingTeacherChoice, setPendingTeacherChoice] = useState(false);
  const [reminderHours, setReminderHours] = useState(24);
  const [pushEnabled, setPushEnabled] = useState(true);
  const [prefsSaved, setPrefsSaved] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  const isFullPageAuth = pathname === "/signin" || pathname === "/reset-password";
  const isNotificationsTab = pathname.startsWith("/notifications");

  useEffect(() => {
    setProfileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!profileMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setProfileMenuOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    let active = true;
    async function syncUser() {
      if (typeof window !== "undefined") {
        setPendingTeacherChoice(sessionStorage.getItem("sc_pending_teacher_choice") === "1");
      }
      const res = await fetchCurrentUser();
      if (!active) return;
      if (res.ok) {
        setUser((prev) => {
          if (prev && prev.role !== res.data.user.role && typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("sc-role-synced", { detail: res.data.user }));
          }
          return res.data.user;
        });
        if (
          typeof window !== "undefined" &&
          (res.data.user.role !== "student" ||
            res.data.user.teacherVerificationStatus === "rejected")
        ) {
          sessionStorage.removeItem("sc_pending_teacher_choice");
          setPendingTeacherChoice(false);
        }
        if (typeof window !== "undefined") {
          const postLoginNext = sessionStorage.getItem("sc_post_login_next");
          if (
            postLoginNext &&
            postLoginNext.startsWith("/") &&
            !postLoginNext.startsWith("//") &&
            pathname === "/"
          ) {
            sessionStorage.removeItem("sc_post_login_next");
            router.replace(postLoginNext);
          }
        }
        void fetchNotifications(true, 1).then((nRes) => {
          if (active && nRes.ok) {
            setUnreadCount(nRes.data.unreadCount);
          }
        });
        if (pathname.startsWith("/notifications")) {
          void fetchNotificationPreferences().then((pRes) => {
            if (active && pRes.ok) {
              setReminderHours(pRes.data.preferences.eventReminderHours);
              setPushEnabled(pRes.data.preferences.pushEnabled);
            }
          });
        }
      } else if (res.error.code === "UNAUTHORIZED") {
        setUser(null);
        setUnreadCount(0);
        if (
          !isFullPageAuth &&
          typeof window !== "undefined" &&
          !sessionStorage.getItem("sc_guest_ping")
        ) {
          sessionStorage.setItem("sc_guest_ping", "1");
          recordGuestVisit();
        }
      }
    }

    void syncUser();
    let lastFocusSync = 0;
    const onAuthChanged = () => void syncUser();
    const onFocusOrVisible = () => {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusSync < 3000) return;
      lastFocusSync = now;
      void syncUser();
    };
    const onNotificationsChanged = () => {
      void fetchNotifications(true, 1).then((nRes) => {
        if (active && nRes.ok) {
          setUnreadCount(nRes.data.unreadCount);
        }
      });
    };
    window.addEventListener("sc-auth-changed", onAuthChanged);
    window.addEventListener("sc-notifications-changed", onNotificationsChanged);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      active = false;
      window.removeEventListener("sc-auth-changed", onAuthChanged);
      window.removeEventListener("sc-notifications-changed", onNotificationsChanged);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [pathname, isFullPageAuth]);

  async function handleSaveTopbarPrefs(e: FormEvent) {
    e.preventDefault();
    setPrefsSaved(false);
    const res = await updateNotificationPreferences({
      eventReminderHours: reminderHours,
      pushEnabled,
    });
    if (res.ok) {
      setPrefsSaved(true);
      window.setTimeout(() => setPrefsSaved(false), 2000);
    }
  }

  async function handleSignOut() {
    setProfileMenuOpen(false);
    await logoutSession();
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("sc_pending_teacher_choice");
      sessionStorage.removeItem("sc_onboarding_deferred");
      sessionStorage.removeItem("sc_guest_demo");
      window.dispatchEvent(new CustomEvent("sc-auth-changed"));
    }
    router.replace("/signin");
  }

  if (isFullPageAuth) {
    return <main className="sc-fullpage-main">{children}</main>;
  }

  const navItems: NavItem[] = !user
    ? [
        { href: "/", label: "Home" },
        { href: "/notes", label: "Notes" },
        { href: "/events", label: "Events" },
        { href: "/timetable", label: "Timetable" },
        { href: "/assignments", label: "Assignments" },
      ]
    : user.role === "admin"
      ? [
          { href: "/", label: "Admin Home" },
          { href: "/admin/users", label: "Users" },
          { href: "/admin/whatsapp", label: "WhatsApp" },
          { href: "/events", label: "Events" },
          { href: "/assistant", label: "AI Bot" },
        ]
      : user.role === "hod"
        ? [
            { href: "/", label: "Home" },
            { href: "/notes", label: "Notes" },
            { href: "/events", label: "Events" },
            { href: "/timetable", label: "Timetable" },
            { href: "/assistant", label: "AI Bot" },
          ]
        : user.role === "teacher"
          ? [
              { href: "/", label: "Home" },
              { href: "/notes", label: "Notes" },
              { href: "/events", label: "Events" },
              { href: "/timetable", label: "Timetable" },
              { href: "/assignments", label: "Assignments" },
              { href: "/assistant", label: "AI Bot" },
            ]
          : [
              { href: "/", label: "Home" },
              { href: "/notes", label: "Notes" },
              { href: "/events", label: "Events" },
              { href: "/timetable", label: "Timetable" },
              { href: "/assignments", label: "Assignments" },
              { href: "/assistant", label: "AI Bot" },
            ];

  const isVerifiedTeacher =
    user !== null &&
    user.role === "teacher" &&
    (user.teacherVerificationStatus === "approved" ||
      ((user.teacherVerificationStatus === null || user.teacherVerificationStatus === undefined) &&
        user.branchIds.length > 0));
  const isTeacherDisplay =
    user !== null &&
    (user.role === "teacher" ||
      user.teacherVerificationStatus === "pending" ||
      (user.role === "student" &&
        pendingTeacherChoice &&
        user.teacherVerificationStatus !== "rejected"));

  function renderVerifiedBlueTick() {
    return (
      <span
        aria-label="Verified teacher"
        title="Verified by HOD / Admin"
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: "16px",
          height: "16px",
          borderRadius: "999px",
          background: "#1d9bf0",
          color: "#ffffff",
          fontSize: "10px",
          fontWeight: 800,
          marginLeft: "5px",
          verticalAlign: "middle",
        }}
      >
        ✓
      </span>
    );
  }

  return (
    <div className="app-layout">
      <div className="sc-global-cosmic-bg" aria-hidden="true">
        <CosmicDotCanvas count={260} className="sc-global-cosmic-bg__scene" />
      </div>
      <SplashIntro />
      <ThemeWaveTransition />

      <main className="app-main sc-stage" style={{ width: "100%" }}>
        <header className="sc-topbar sc-glass">
          <div
            className="sc-topbar__title"
            style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}
          >
            <Link
              href="/"
              title="Campus — AI-Powered Collaboration"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "0.55rem",
                textDecoration: "none",
                color: "inherit",
                fontWeight: 700,
                fontSize: "1.02rem",
              }}
            >
              <img
                src="/images/logo-mark.png"
                alt="Campus logo"
                width={30}
                height={30}
                style={{ objectFit: "cover", borderRadius: "8px", flexShrink: 0 }}
              />
              <span>Campus</span>
            </Link>
            {user ? (
              isTeacherDisplay ? (
                <div
                  style={{
                    display: "inline-flex",
                    flexDirection: "column",
                    alignItems: "flex-start",
                  }}
                >
                  <span className={`badge ${isVerifiedTeacher ? "badge--ok" : "badge--pending"}`}>
                    TEACHER
                    {isVerifiedTeacher ? renderVerifiedBlueTick() : null}
                  </span>
                  {!isVerifiedTeacher ? (
                    <span
                      className="muted"
                      style={{ fontSize: "0.72rem", marginTop: "2px", paddingLeft: "2px" }}
                    >
                      Not verified
                    </span>
                  ) : null}
                </div>
              ) : (
                <span className="badge badge--ok">{user.role.toUpperCase()}</span>
              )
            ) : null}
          </div>
          <div
            className="sc-topbar__actions"
            style={{ flexDirection: "column", alignItems: "flex-end", gap: "0.35rem" }}
          >
            {user ? (
              <>
                <div
                  className="row"
                  style={{ alignItems: "center", gap: "0.5rem", position: "relative" }}
                >
                  {(user.role === "hod" || user.role === "teacher" || user.role === "admin") && (
                    <Link
                      href="/approvals"
                      className="btn btn--secondary"
                      style={{
                        minHeight: "34px",
                        padding: "0.3rem 0.75rem",
                        fontSize: "0.82rem",
                      }}
                    >
                      Approvals
                    </Link>
                  )}

                  <Link
                    href="/notifications"
                    aria-label="Notifications"
                    className="btn btn--secondary"
                    style={{
                      minHeight: "34px",
                      padding: "0.3rem 0.65rem",
                      fontSize: "0.82rem",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                    }}
                  >
                    <svg
                      width={16}
                      height={16}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.8}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                    {unreadCount > 0 ? (
                      <span
                        className="badge badge--ok"
                        style={{
                          minHeight: "18px",
                          padding: "0 6px",
                          fontSize: "0.7rem",
                          borderRadius: "999px",
                        }}
                      >
                        {unreadCount}
                      </span>
                    ) : null}
                  </Link>

                  <div ref={profileMenuRef} style={{ position: "relative" }}>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={profileMenuOpen}
                      onClick={() => setProfileMenuOpen((v) => !v)}
                      className="btn btn--secondary"
                      style={{
                        minHeight: "34px",
                        padding: "0.25rem 0.6rem 0.25rem 0.35rem",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        borderRadius: "999px",
                      }}
                    >
                      {user.photoUrl ? (
                        <img
                          src={user.photoUrl}
                          alt={user.name}
                          width={26}
                          height={26}
                          referrerPolicy="no-referrer"
                          style={{
                            borderRadius: "999px",
                            objectFit: "cover",
                            border: "1px solid var(--border)",
                          }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          style={{
                            width: "26px",
                            height: "26px",
                            borderRadius: "999px",
                            background: "linear-gradient(135deg, #4f46e5, #0ea5e9)",
                            color: "#fff",
                            fontSize: "0.76rem",
                            fontWeight: 700,
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span style={{ fontSize: "0.84rem", fontWeight: 600 }}>
                        {user.name || user.email}
                      </span>
                      <span aria-hidden="true" style={{ fontSize: "0.75rem", opacity: 0.85 }}>
                        ▾
                      </span>
                    </button>

                    {profileMenuOpen && (
                      <div
                        role="menu"
                        className="card stack"
                        style={{
                          position: "absolute",
                          right: 0,
                          top: "calc(100% + 8px)",
                          minWidth: "190px",
                          padding: "0.45rem",
                          gap: "0.25rem",
                          zIndex: 80,
                          backdropFilter: "blur(16px)",
                        }}
                      >
                        <Link
                          role="menuitem"
                          href="/profile"
                          className="btn btn--ghost"
                          style={{ justifyContent: "flex-start", width: "100%" }}
                          onClick={() => setProfileMenuOpen(false)}
                        >
                          Profile
                        </Link>
                        {(user.role === "hod" ||
                          user.role === "teacher" ||
                          user.role === "cr" ||
                          user.role === "admin") && (
                          <Link
                            role="menuitem"
                            href="/associations"
                            className="btn btn--ghost"
                            style={{ justifyContent: "flex-start", width: "100%" }}
                            onClick={() => setProfileMenuOpen(false)}
                          >
                            Associations
                          </Link>
                        )}
                        <Link
                          role="menuitem"
                          href="/settings"
                          className="btn btn--ghost"
                          style={{ justifyContent: "flex-start", width: "100%" }}
                          onClick={() => setProfileMenuOpen(false)}
                        >
                          Settings
                        </Link>
                        <hr
                          style={{
                            border: "none",
                            borderTop: "1px solid var(--border)",
                            margin: "0.2rem 0",
                          }}
                        />
                        <button
                          type="button"
                          role="menuitem"
                          className="btn btn--danger"
                          style={{ justifyContent: "flex-start", width: "100%" }}
                          onClick={handleSignOut}
                        >
                          Sign Out
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                {isNotificationsTab ? (
                  <form className="sc-reminder-mini" onSubmit={handleSaveTopbarPrefs}>
                    <span className="muted">Remind</span>
                    <input
                      type="number"
                      aria-label="Reminder hours before event"
                      min={1}
                      max={168}
                      value={reminderHours}
                      onChange={(e) => setReminderHours(Number(e.target.value))}
                    />
                    <span className="muted">h</span>
                    <label
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "0.25rem",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={pushEnabled}
                        onChange={(e) => setPushEnabled(e.target.checked)}
                      />
                      <span>Push</span>
                    </label>
                    <button
                      type="submit"
                      className="btn sc-btn-primary"
                      style={{ padding: "0.22rem 0.6rem", fontSize: "0.72rem", minHeight: "auto" }}
                    >
                      {prefsSaved ? "Saved" : "Save"}
                    </button>
                  </form>
                ) : null}
              </>
            ) : (
              <Link
                href="/signin"
                className="btn sc-btn-primary"
                style={{ minHeight: "36px", padding: "0.35rem 1rem", fontSize: "0.86rem" }}
              >
                Sign In
              </Link>
            )}
          </div>
        </header>
        <div className="app-main__inner sc-page-transition" style={{ paddingBottom: "5.25rem" }}>
          {children}
        </div>
      </main>
      <LiquidGlassBottomNav items={navItems} />
    </div>
  );
}
