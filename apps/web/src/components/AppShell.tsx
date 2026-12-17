"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { AuthenticatedUser, NotificationDto } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  fetchNotifications,
  logoutSession,
  markNotificationRead,
  recordGuestVisit,
} from "../lib/api";
import { resolveNotificationHref } from "../lib/notification-nav";
import { CosmicDotCanvas } from "./CosmicDotCanvas";
import { LiquidGlassBottomNav } from "./LiquidGlassBottomNav";
import { RouteTransitionStage } from "./RouteTransitionStage";
import { SplashIntro } from "./SplashIntro";
import { ThemeWaveTransition } from "./ThemeWaveTransition";
import { spawnCompositorWave } from "../lib/flip";

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly badge?: number;
}

function safeSessionGet(key: string): string | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage access errors in strict browser privacy modes
  }
}

function safeSessionRemove(key: string): void {
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in strict browser privacy modes
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [recentNotifications, setRecentNotifications] = useState<NotificationDto[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const notifMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const lastPointerWaveMsRef = useRef(0);

  const isFullPageAuth = pathname === "/signin" || pathname === "/reset-password";

  useEffect(() => {
    setProfileMenuOpen(false);
    setNotifMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!profileMenuOpen && !notifMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
      if (notifMenuRef.current && !notifMenuRef.current.contains(target)) {
        setNotifMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setProfileMenuOpen(false);
        setNotifMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileMenuOpen, notifMenuOpen]);

  useEffect(() => {
    let active = true;
    async function syncUser() {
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
          safeSessionRemove("sc_pending_teacher_choice");
        }
        if (typeof window !== "undefined") {
          const postLoginNext = safeSessionGet("sc_post_login_next");
          if (
            postLoginNext &&
            postLoginNext.startsWith("/") &&
            !postLoginNext.startsWith("//") &&
            pathname === "/"
          ) {
            safeSessionRemove("sc_post_login_next");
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
        if (!isFullPageAuth && typeof window !== "undefined" && !safeSessionGet("sc_guest_ping")) {
          safeSessionSet("sc_guest_ping", "1");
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

  async function toggleNotifMenu() {
    const nextOpen = !notifMenuOpen;
    setProfileMenuOpen(false);
    setNotifMenuOpen(nextOpen);
    if (!nextOpen || !user || user.id.startsWith("preview-")) return;
    setNotifLoading(true);
    const nRes = await fetchNotifications(false, 100);
    setNotifLoading(false);
    if (nRes.ok) {
      setRecentNotifications(nRes.data.notifications);
      setUnreadCount(nRes.data.unreadCount);
    }
  }

  async function handleNotificationClick(n: NotificationDto) {
    setNotifMenuOpen(false);
    if (n.readAt === null && user && !user.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      setRecentNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, readAt: nowIso } : item)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      const res = await markNotificationRead(n.id);
      if (res.ok && typeof window !== "undefined") {
        window.dispatchEvent(new Event("sc-notifications-changed"));
      }
    }
    router.push(resolveNotificationHref(n));
  }

  async function handleSignOut() {
    setProfileMenuOpen(false);
    await logoutSession();
    if (typeof window !== "undefined") {
      safeSessionRemove("sc_pending_teacher_choice");
      safeSessionRemove("sc_onboarding_deferred");
      safeSessionRemove("sc_guest_demo");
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
        { href: "/classes", label: "Classes" },
        { href: "/schedule", label: "Schedule" },
      ]
    : user.role === "admin"
      ? [
          { href: "/", label: "Admin Home" },
          { href: "/admin/users", label: "Users" },
          { href: "/admin/whatsapp", label: "WhatsApp" },
        ]
      : [
          { href: "/", label: "Home" },
          { href: "/classes", label: "Classes" },
          { href: "/schedule", label: "Schedule" },
        ];

  const isTeacherDisplay = user !== null && user.role === "teacher";

  function renderVerifiedBlueTick() {
    return (
      <span
        aria-label="Verified teacher"
        title="Verified Teacher"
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

  function triggerControlWave(targetEl: EventTarget | null, clientX: number, clientY: number) {
    const target = (targetEl as HTMLElement | null)?.closest<HTMLElement>(
      ".btn:not(:disabled), .sc-choice-card, .sc-segmented__tab",
    );
    if (target) {
      spawnCompositorWave(target, clientX, clientY);
    }
  }

  function handleLayoutPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    lastPointerWaveMsRef.current = performance.now();
    triggerControlWave(e.target, e.clientX, e.clientY);
  }

  function handleLayoutMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    if (e.button !== 0 || performance.now() - lastPointerWaveMsRef.current < 80) return;
    triggerControlWave(e.target, e.clientX, e.clientY);
  }

  return (
    <div
      className="app-layout"
      onPointerDown={handleLayoutPointerDown}
      onMouseDown={handleLayoutMouseDown}
    >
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
                <span className="badge badge--ok">
                  TEACHER
                  {renderVerifiedBlueTick()}
                </span>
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
                  {(user.role === "teacher" || user.role === "admin") && (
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

                  <div ref={notifMenuRef} style={{ position: "relative" }}>
                    <button
                      type="button"
                      aria-label="Notifications"
                      aria-haspopup="dialog"
                      aria-expanded={notifMenuOpen}
                      onClick={() => void toggleNotifMenu()}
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
                    </button>

                    {notifMenuOpen && (
                      <div
                        role="dialog"
                        aria-label="Notifications"
                        className="card stack sc-enter"
                        style={{
                          position: "absolute",
                          right: 0,
                          top: "calc(100% + 8px)",
                          width: "min(360px, calc(100vw - 1.5rem))",
                          maxHeight: "420px",
                          padding: "0.75rem",
                          gap: "0.55rem",
                          zIndex: 80,
                          backdropFilter: "blur(18px)",
                          transformOrigin: "top right",
                          boxShadow: "0 18px 42px rgba(2, 6, 23, 0.22)",
                        }}
                      >
                        <div
                          className="row"
                          style={{
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "0.4rem",
                            paddingBottom: "0.35rem",
                            borderBottom: "1px solid var(--border)",
                          }}
                        >
                          <strong style={{ fontSize: "0.88rem" }}>
                            Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
                          </strong>
                          <span className="muted" style={{ fontSize: "0.72rem" }}>
                            Click to open
                          </span>
                        </div>

                        <div
                          className="stack"
                          style={{
                            gap: "0.4rem",
                            overflowY: "auto",
                            maxHeight: "330px",
                            paddingRight: "0.15rem",
                          }}
                        >
                          {notifLoading ? (
                            <p className="muted" style={{ margin: 0, fontSize: "0.78rem" }}>
                              Loading notifications...
                            </p>
                          ) : recentNotifications.length === 0 ? (
                            <p className="muted" style={{ margin: 0, fontSize: "0.78rem" }}>
                              No notifications right now.
                            </p>
                          ) : (
                            recentNotifications.map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                className="list-item"
                                onClick={() => void handleNotificationClick(n)}
                                style={{
                                  width: "100%",
                                  textAlign: "left",
                                  cursor: "pointer",
                                  padding: "0.52rem 0.62rem",
                                  gap: "0.22rem",
                                  fontSize: "0.78rem",
                                  display: "flex",
                                  flexDirection: "column",
                                  borderColor:
                                    n.readAt === null
                                      ? "rgba(20, 184, 166, 0.45)"
                                      : "var(--border)",
                                  background:
                                    n.readAt === null ? "rgba(20, 184, 166, 0.08)" : undefined,
                                }}
                              >
                                <div
                                  className="row"
                                  style={{
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: "0.4rem",
                                    width: "100%",
                                  }}
                                >
                                  <strong
                                    style={{
                                      fontSize: "0.8rem",
                                      overflow: "hidden",
                                      textOverflow: "ellipsis",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {n.title}
                                  </strong>
                                  {n.readAt === null ? (
                                    <span
                                      aria-label="Unread"
                                      style={{
                                        width: "8px",
                                        height: "8px",
                                        borderRadius: "999px",
                                        background: "#14b8a6",
                                        flexShrink: 0,
                                      }}
                                    />
                                  ) : null}
                                </div>
                                <div
                                  className="muted"
                                  style={{
                                    fontSize: "0.74rem",
                                    lineHeight: 1.35,
                                    display: "-webkit-box",
                                    WebkitLineClamp: 2,
                                    WebkitBoxOrient: "vertical",
                                    overflow: "hidden",
                                  }}
                                >
                                  {n.body}
                                </div>
                                <span
                                  className="muted"
                                  style={{ fontSize: "0.68rem", opacity: 0.78 }}
                                >
                                  {new Date(n.createdAt).toLocaleString()}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div ref={profileMenuRef} style={{ position: "relative" }}>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={profileMenuOpen}
                      onClick={() => {
                        setNotifMenuOpen(false);
                        setProfileMenuOpen((v) => !v);
                      }}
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
                        className="card stack sc-enter"
                        style={{
                          position: "absolute",
                          right: 0,
                          top: "calc(100% + 8px)",
                          minWidth: "190px",
                          padding: "0.45rem",
                          gap: "0.25rem",
                          zIndex: 80,
                          backdropFilter: "blur(16px)",
                          transformOrigin: "top right",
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
        <RouteTransitionStage>{children}</RouteTransitionStage>
      </main>
      <LiquidGlassBottomNav items={navItems} />
    </div>
  );
}
