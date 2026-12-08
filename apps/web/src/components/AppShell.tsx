"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  fetchNotificationPreferences,
  fetchNotifications,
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

  const isFullPageAuth = pathname === "/signin" || pathname === "/reset-password";
  const isNotificationsTab = pathname.startsWith("/notifications");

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
        { href: "/signin", label: "Login" },
      ]
    : user.role === "admin"
      ? [
          { href: "/", label: "Admin Home" },
          { href: "/admin/users", label: "Users" },
          { href: "/admin/whatsapp", label: "WhatsApp" },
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
      : user.role === "hod"
        ? [
            { href: "/", label: "Home" },
            { href: "/events", label: "Events" },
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
                { href: "/timetable", label: "Timetable" },
                { href: "/assignments", label: "Assignments" },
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
                { href: "/timetable", label: "Timetable" },
                { href: "/assignments", label: "Assignments" },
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
                <Link
                  href="/profile"
                  className="row"
                  title="Edit Profile & Photo"
                  style={{
                    alignItems: "center",
                    gap: "0.55rem",
                    textDecoration: "none",
                    color: "inherit",
                  }}
                >
                  {user.photoUrl ? (
                    <img
                      src={user.photoUrl}
                      alt={user.name}
                      width={30}
                      height={30}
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
                        width: "30px",
                        height: "30px",
                        borderRadius: "999px",
                        background: "linear-gradient(135deg, #4f46e5, #0ea5e9)",
                        color: "#fff",
                        fontSize: "0.8rem",
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span style={{ fontSize: "0.86rem", fontWeight: 600 }}>
                    {user.name || user.email}
                  </span>
                </Link>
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
            ) : null}
          </div>
        </header>
        <div key={pathname} className="app-main__inner sc-page-transition" style={{ paddingBottom: "5.25rem" }}>
          {children}
        </div>
      </main>
      <LiquidGlassBottomNav items={navItems} />
    </div>
  );
}
