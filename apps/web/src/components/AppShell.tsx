"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchNotifications, logoutSession, recordGuestVisit } from "../lib/api";
import { getPerfTier } from "../lib/perf-tier";
import { SignInButton } from "./SignInButton";
import { SplashIntro } from "./SplashIntro";

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly badge?: number;
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [showSignOutConfirm, setShowSignOutConfirm] = useState(false);
  const [pendingTeacherChoice, setPendingTeacherChoice] = useState(false);

  const isFullPageAuth = pathname === "/signin" || pathname === "/reset-password";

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
      setAuthChecked(true);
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

  useEffect(() => {
    function handleButtonWave(e: PointerEvent) {
      const target = e.target as HTMLElement | null;
      const btn = target?.closest?.(
        ".btn, .sc-choice-card, .sc-segmented__tab",
      ) as HTMLElement | null;
      if (!btn || (btn as HTMLButtonElement).disabled) return;

      const rect = btn.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const maxX = Math.max(x, rect.width - x);
      const maxY = Math.max(y, rect.height - y);
      const diameter = Math.hypot(maxX, maxY) * 2.1;

      const wave = document.createElement("span");
      wave.className = "sc-btn-wave";
      wave.style.width = `${diameter}px`;
      wave.style.height = `${diameter}px`;
      wave.style.left = `${x}px`;
      wave.style.top = `${y}px`;
      btn.appendChild(wave);

      const cleanup = () => wave.remove();
      wave.addEventListener("animationend", cleanup, { once: true });
      window.setTimeout(cleanup, 650);
    }

    document.addEventListener("pointerdown", handleButtonWave);
    return () => document.removeEventListener("pointerdown", handleButtonWave);
  }, []);

  async function handleLogout() {
    await logoutSession();
    if (typeof window !== "undefined") {
      sessionStorage.removeItem("sc_pending_teacher_choice");
      sessionStorage.removeItem("sc_onboarding_deferred");
      sessionStorage.removeItem("sc_guest_demo");
    }
    setPendingTeacherChoice(false);
    setUser(null);
    setUnreadCount(0);
    window.location.href = "/";
  }

  if (isFullPageAuth) {
    return <main className="sc-fullpage-main">{children}</main>;
  }

  const navItems: NavItem[] = !user
    ? [
        { href: "/", label: "Home" },
        { href: "/notes", label: "Notes" },
        { href: "/events", label: "Events" },
        { href: "/calendar", label: "Calendar" },
        { href: "/timetable", label: "Timetable" },
        { href: "/assignments", label: "Assignments" },
      ]
    : user.role === "admin"
      ? [
          { href: "/", label: "Admin Home" },
          { href: "/admin/users", label: "Users & Permissions" },
          { href: "/admin/settings/ai", label: "API Keys & AI" },
          { href: "/admin/whatsapp", label: "WhatsApp Bot" },
          { href: "/approvals", label: "Approvals" },
          { href: "/notes", label: "Notes" },
          { href: "/events", label: "Events" },
          { href: "/calendar", label: "Calendar" },
          { href: "/timetable", label: "Timetable" },
          { href: "/assistant", label: "AI Bot" },
          {
            href: "/notifications",
            label: "Notifications",
            badge: unreadCount > 0 ? unreadCount : undefined,
          },
          { href: "/profile", label: "Profile" },
          { href: "/settings", label: "Settings" },
        ]
      : user.role === "hod"
        ? [
            { href: "/", label: "Home" },
            { href: "/notes", label: "Notes" },
            { href: "/events", label: "Events" },
            { href: "/calendar", label: "Calendar" },
            { href: "/timetable", label: "Timetable" },
            { href: "/associations", label: "Associations" },
            { href: "/approvals", label: "Approvals" },
            { href: "/assistant", label: "AI Bot" },
            {
              href: "/notifications",
              label: "Notifications",
              badge: unreadCount > 0 ? unreadCount : undefined,
            },
            { href: "/profile", label: "Profile" },
            { href: "/settings", label: "Settings" },
          ]
        : user.role === "teacher"
          ? [
              { href: "/", label: "Home" },
              { href: "/notes", label: "Notes" },
              { href: "/events", label: "Events" },
              { href: "/calendar", label: "Calendar" },
              { href: "/timetable", label: "Timetable" },
              { href: "/associations", label: "Associations" },
              { href: "/approvals", label: "Approvals" },
              { href: "/assistant", label: "AI Bot" },
              {
                href: "/notifications",
                label: "Notifications",
                badge: unreadCount > 0 ? unreadCount : undefined,
              },
              { href: "/profile", label: "Profile" },
              { href: "/settings", label: "Settings" },
            ]
          : user.role === "cr"
            ? [
                { href: "/", label: "Home" },
                { href: "/notes", label: "Notes" },
                { href: "/events", label: "Events" },
                { href: "/calendar", label: "Calendar" },
                { href: "/timetable", label: "Timetable" },
                { href: "/assignments", label: "Assignments" },
                { href: "/associations", label: "Associations" },
                { href: "/assistant", label: "AI Bot" },
                {
                  href: "/notifications",
                  label: "Notifications",
                  badge: unreadCount > 0 ? unreadCount : undefined,
                },
                { href: "/profile", label: "Profile" },
                { href: "/settings", label: "Settings" },
              ]
            : [
                { href: "/", label: "Home" },
                { href: "/notes", label: "Notes" },
                { href: "/events", label: "Events" },
                { href: "/calendar", label: "Calendar" },
                { href: "/timetable", label: "Timetable" },
                { href: "/assignments", label: "Assignments" },
                { href: "/friends", label: "Friends" },
                { href: "/assistant", label: "AI Bot" },
                {
                  href: "/notifications",
                  label: "Notifications",
                  badge: unreadCount > 0 ? unreadCount : undefined,
                },
                { href: "/profile", label: "Profile" },
                { href: "/settings", label: "Settings" },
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

  function navigateWithTransition(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
    setMobileOpen(false);
    if (
      e.metaKey ||
      e.ctrlKey ||
      e.shiftKey ||
      e.altKey ||
      e.button !== 0 ||
      pathname === href ||
      getPerfTier() === "low"
    ) {
      return;
    }
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => unknown;
    };
    if (typeof doc.startViewTransition === "function") {
      e.preventDefault();
      doc.startViewTransition(() => {
        router.push(href);
      });
    }
  }

  return (
    <div className="app-layout">
      <SplashIntro />
      <aside
        className={`sidebar sc-glass ${mobileOpen ? "sidebar--open" : ""}`}
        aria-label="Sidebar"
      >
        <div className="sidebar__brand">
          <Link href="/" className="sidebar__logo" onClick={() => setMobileOpen(false)}>
            SmartCampus AI
          </Link>
          <button
            type="button"
            className="sidebar__toggle"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label="Toggle navigation"
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? "✕" : "☰"}
          </button>
        </div>

        <nav className="sidebar__nav" aria-label="Primary">
          {navItems.map((item) => {
            const isActive = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`sidebar__link ${isActive ? "sidebar__link--active" : ""}`}
                onClick={(e) => navigateWithTransition(e, item.href)}
              >
                <span>{item.label}</span>
                {item.badge !== undefined && <span className="sidebar__badge">{item.badge}</span>}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar__footer">
          {user ? (
            <div className="sidebar__user">
              <div className="sidebar__user-name">{user.name}</div>
              {isTeacherDisplay ? (
                <div>
                  <div style={{ fontSize: "0.8rem", fontWeight: 600, color: "var(--muted)" }}>
                    TEACHER
                    {isVerifiedTeacher ? renderVerifiedBlueTick() : null}
                  </div>
                  {!isVerifiedTeacher ? (
                    <div className="muted" style={{ fontSize: "0.72rem", marginTop: "2px" }}>
                      Not verified
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="muted" style={{ fontSize: "0.78rem" }}>
                  Signed in
                </div>
              )}
              <button
                type="button"
                className="btn btn--secondary"
                style={{ width: "100%", marginTop: "0.5rem" }}
                onClick={() => setShowSignOutConfirm(true)}
              >
                Sign out
              </button>
            </div>
          ) : (
            <div className="muted" style={{ fontSize: "0.8rem" }}>
              Demo preview mode
            </div>
          )}
        </div>
      </aside>

      <main className="app-main sc-stage">
        <header className="sc-topbar sc-glass">
          <div className="sc-topbar__title">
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
            ) : authChecked ? (
              <span className="badge badge--pending">Guest Demo Mode</span>
            ) : null}
          </div>
          <div className="sc-topbar__actions">
            {user ? (
              <div className="row" style={{ alignItems: "center", gap: "0.55rem" }}>
                {user.photoUrl ? (
                  <img
                    src={user.photoUrl}
                    alt={user.name}
                    width={28}
                    height={28}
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
                      width: "28px",
                      height: "28px",
                      borderRadius: "999px",
                      background: "linear-gradient(135deg, #4f46e5, #0ea5e9)",
                      color: "#fff",
                      fontSize: "0.78rem",
                      fontWeight: 700,
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="muted" style={{ fontSize: "0.85rem" }}>
                  {user.email}
                </span>
              </div>
            ) : authChecked ? (
              <SignInButton next={pathname === "/" ? undefined : pathname} />
            ) : null}
          </div>
        </header>
        <div className="app-main__inner">{children}</div>
      </main>

      {showSignOutConfirm ? (
        <div
          className="sc-glass"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sc-signout-title"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.58)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1200,
            padding: "16px",
          }}
        >
          <div
            className="card stack"
            style={{
              width: "100%",
              maxWidth: "380px",
              padding: "24px",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.3)",
            }}
          >
            <h2 id="sc-signout-title" className="card__title" style={{ margin: 0 }}>
              Sign out?
            </h2>
            <p className="muted" style={{ margin: 0, fontSize: "0.9rem" }}>
              Are you sure you want to sign out of your SmartCampus AI account?
            </p>
            <div
              className="row"
              style={{ justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}
            >
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setShowSignOutConfirm(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn--danger"
                onClick={() => {
                  setShowSignOutConfirm(false);
                  void handleLogout();
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
