"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Image from "next/image";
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
import { EnsureQueryProvider, queryKeys } from "../lib/query-client";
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
  return (
    <EnsureQueryProvider>
      <AppShellInner>{children}</AppShellInner>
    </EnsureQueryProvider>
  );
}

function AppShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const notifMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const prevRoleRef = useRef<string | null>(null);
  const lastPointerWaveMsRef = useRef(0);

  const isFullPageAuth = pathname === "/signin" || pathname === "/reset-password";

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

  const unreadQuery = useQuery({
    queryKey: queryKeys.notifications(true, 1),
    enabled: Boolean(user && !user.id.startsWith("preview-")),
    queryFn: async () => {
      const res = await fetchNotifications(true, 1);
      return res.ok ? res.data : { notifications: [] as NotificationDto[], unreadCount: 0 };
    },
    staleTime: 8_000,
  });

  const recentNotifsQuery = useQuery({
    queryKey: queryKeys.notifications(false, 100),
    enabled: notifMenuOpen && Boolean(user && !user.id.startsWith("preview-")),
    queryFn: async () => {
      const res = await fetchNotifications(false, 100);
      return res.ok ? res.data : { notifications: [] as NotificationDto[], unreadCount: 0 };
    },
    staleTime: 5_000,
  });

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;
  const recentNotifications = recentNotifsQuery.data?.notifications ?? [];
  const notifLoading = recentNotifsQuery.isFetching;

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("sc-notifications-changed"));
      }
    },
  });

  useEffect(() => {
    setProfileMenuOpen(false);
    setNotifMenuOpen(false);
  }, [pathname]);

  // Clear one-shot chunk recovery guards after a clean, stable render
  useEffect(() => {
    const timer = window.setTimeout(() => {
      safeSessionRemove("sc_chunk_reload_attempted");
      safeSessionRemove("sc_global_reload_attempted");
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  // Deployment skew detector: compare bundled buildId against live /api/version
  useEffect(() => {
    const clientBuildId = process.env.NEXT_PUBLIC_BUILD_ID;
    if (!clientBuildId || process.env.NODE_ENV !== "production") return;
    let active = true;
    const checkVersion = async () => {
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        if (!r.ok || !active) return;
        const data = (await r.json()) as { buildId?: string };
        if (active && data.buildId && data.buildId !== "dev" && data.buildId !== clientBuildId) {
          setUpdateAvailable(true);
        }
      } catch {
        // Ignore transient offline errors
      }
    };
    const onFocus = () => {
      if (document.visibilityState === "visible") void checkVersion();
    };
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onFocus);
    };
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
    if (user) {
      if (
        prevRoleRef.current &&
        prevRoleRef.current !== user.role &&
        typeof window !== "undefined"
      ) {
        window.dispatchEvent(new CustomEvent("sc-role-synced", { detail: user }));
      }
      prevRoleRef.current = user.role;
      if (
        typeof window !== "undefined" &&
        (user.role !== "student" || user.teacherVerificationStatus === "rejected")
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
    } else if (authQuery.isFetched && !isFullPageAuth) {
      prevRoleRef.current = null;
      if (typeof window !== "undefined" && !safeSessionGet("sc_guest_ping")) {
        safeSessionSet("sc_guest_ping", "1");
        recordGuestVisit();
      }
    }
  }, [user, authQuery.isFetched, pathname, isFullPageAuth, router]);

  useEffect(() => {
    let lastFocusSync = 0;
    const onAuthChanged = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.authMe });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState && document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusSync < 3000) return;
      lastFocusSync = now;
      void queryClient.invalidateQueries({ queryKey: queryKeys.authMe });
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(true, 1) });
    };
    const onNotificationsChanged = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
    };
    window.addEventListener("sc-auth-changed", onAuthChanged);
    window.addEventListener("sc-notifications-changed", onNotificationsChanged);
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("sc-auth-changed", onAuthChanged);
      window.removeEventListener("sc-notifications-changed", onNotificationsChanged);
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [queryClient]);

  function toggleNotifMenu() {
    const nextOpen = !notifMenuOpen;
    setProfileMenuOpen(false);
    setNotifMenuOpen(nextOpen);
    if (nextOpen && user && !user.id.startsWith("preview-")) {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notifications(false, 100) });
    }
  }

  async function handleNotificationClick(n: NotificationDto) {
    setNotifMenuOpen(false);
    if (n.readAt === null && user && !user.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      queryClient.setQueryData(
        queryKeys.notifications(false, 100),
        (old: { notifications: NotificationDto[]; unreadCount: number } | undefined) =>
          old
            ? {
                notifications: old.notifications.map((item) =>
                  item.id === n.id ? { ...item, readAt: nowIso } : item,
                ),
                unreadCount: Math.max(0, old.unreadCount - 1),
              }
            : old,
      );
      queryClient.setQueryData(
        queryKeys.notifications(true, 1),
        (old: { notifications: NotificationDto[]; unreadCount: number } | undefined) =>
          old ? { ...old, unreadCount: Math.max(0, old.unreadCount - 1) } : old,
      );
      await markReadMutation.mutateAsync(n.id);
    }
    router.push(resolveNotificationHref(n));
  }

  async function handleSignOut() {
    setProfileMenuOpen(false);
    await logoutSession();
    queryClient.clear();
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
              <Image
                src="/images/logo-mark.png"
                alt="Campus logo"
                width={30}
                height={30}
                priority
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
                        <Image
                          src={user.photoUrl}
                          alt={user.name}
                          width={26}
                          height={26}
                          unoptimized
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
        {updateAvailable && (
          <div
            role="status"
            className="card row"
            style={{
              margin: "0.75rem auto 0",
              maxWidth: "min(960px, calc(100% - 1.5rem))",
              padding: "0.55rem 0.9rem",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "0.75rem",
              borderColor: "rgba(45, 212, 191, 0.45)",
            }}
          >
            <span style={{ fontSize: "0.84rem" }}>
              A new Campus update was deployed. Reload to load the latest assets.
            </span>
            <button
              type="button"
              className="btn sc-btn-primary"
              style={{ minHeight: "32px", padding: "0.25rem 0.75rem", fontSize: "0.8rem" }}
              onClick={() => window.location.reload()}
            >
              Reload now
            </button>
          </div>
        )}
        <RouteTransitionStage>{children}</RouteTransitionStage>
      </main>
      <LiquidGlassBottomNav items={navItems} />
    </div>
  );
}
