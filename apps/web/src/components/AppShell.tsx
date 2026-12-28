"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronDown, LogIn, LogOut, Settings, Sparkles, User } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { AuthenticatedUser, NotificationDto } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  fetchNotifications,
  logoutSession,
  markNotificationRead,
  recordGuestVisit,
} from "../lib/api";
import { apiBaseUrl } from "../lib/api/client";
import { EnsureQueryProvider, queryKeys } from "../lib/query-client";
import { resolveNotificationHref } from "../lib/notification-nav";
import { hasActiveErrorBoundary } from "../lib/chunk-recovery";
import {
  AiAssistantModal,
  openAiAssistant,
  type AiAssistantOpenDetail,
} from "./ai/AiAssistantModal";
import { CosmicDotCanvas } from "./CosmicDotCanvas";
import { LiquidGlassBottomNav } from "./LiquidGlassBottomNav";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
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
  const [aiOpen, setAiOpen] = useState(false);
  const [aiMode, setAiMode] = useState<"general" | "assignment_builder">("general");
  const [aiClassId, setAiClassId] = useState<string | undefined>(undefined);
  const [aiStarter, setAiStarter] = useState<string | undefined>(undefined);
  const [aiStartLive, setAiStartLive] = useState(false);
  const [signOutFx, setSignOutFx] = useState<{
    readonly role: "teacher" | "student";
    readonly dx: number;
    readonly dy: number;
    readonly stage: "move" | "burst";
  } | null>(null);
  const appLayoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOpenAi = (evt: Event) => {
      const detail = (evt as CustomEvent<AiAssistantOpenDetail>).detail ?? {};
      setAiMode(detail.mode ?? "general");
      setAiClassId(detail.classId);
      setAiStarter(detail.starterPrompt);
      setAiStartLive(Boolean(detail.startLive));
      setNotifMenuOpen(false);
      setProfileMenuOpen(false);
      setAiOpen(true);
    };
    window.addEventListener("sc-ai-chat-open", onOpenAi);
    return () => window.removeEventListener("sc-ai-chat-open", onOpenAi);
  }, []);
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
      if (hasActiveErrorBoundary()) return;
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
        if (
          active &&
          data.buildId &&
          data.buildId !== "dev" &&
          data.buildId !== clientBuildId &&
          safeSessionGet("sc_reloaded_build") !== data.buildId
        ) {
          safeSessionSet("sc_reloaded_build", data.buildId);
          window.location.reload();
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
    const el = appLayoutRef.current;
    if (!el) return;
    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      lastPointerWaveMsRef.current = performance.now();
      triggerControlWave(e.target, e.clientX, e.clientY);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || performance.now() - lastPointerWaveMsRef.current < 80) return;
      triggerControlWave(e.target, e.clientX, e.clientY);
    };
    el.addEventListener("pointerdown", onPointerDown);
    el.addEventListener("mousedown", onMouseDown);
    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("mousedown", onMouseDown);
    };
  }, []);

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

  useEffect(() => {
    if (!user || user.id.startsWith("preview-") || typeof EventSource === "undefined") return;
    const es = new EventSource(`${apiBaseUrl()}/notifications/stream`, { withCredentials: true });
    const onNotif = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
    };
    es.addEventListener("notification.created", onNotif);
    es.addEventListener("file.status", onNotif);
    return () => {
      es.removeEventListener("notification.created", onNotif);
      es.removeEventListener("file.status", onNotif);
      es.close();
    };
  }, [user, queryClient]);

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

  async function handleSignOut(e?: ReactMouseEvent<HTMLButtonElement>) {
    setProfileMenuOpen(false);
    const role: "teacher" | "student" = user?.role === "teacher" ? "teacher" : "student";
    let dx: number;
    let dy: number;
    if (typeof window !== "undefined") {
      const rect = e?.currentTarget?.getBoundingClientRect();
      if (rect && rect.width > 0) {
        dx = rect.left + rect.width / 2 - window.innerWidth / 2;
        dy = rect.top + rect.height / 2 - window.innerHeight / 2;
      } else {
        dx = window.innerWidth / 2 - 140;
        dy = -(window.innerHeight / 2) + 72;
      }
      setSignOutFx({ role, dx, dy, stage: "move" });
    }

    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 280);
    });

    setSignOutFx((prev) => (prev ? { ...prev, stage: "burst" } : null));
    await logoutSession();
    queryClient.clear();
    if (typeof window !== "undefined") {
      safeSessionRemove("sc_pending_teacher_choice");
      safeSessionRemove("sc_onboarding_deferred");
      safeSessionRemove("sc_guest_demo");
      window.dispatchEvent(new CustomEvent("sc-auth-changed"));
    }
    router.replace("/signin");

    window.setTimeout(() => {
      setSignOutFx(null);
    }, 560);
  }

  const teacherSplitPieces = [
    { text: "Si", tx: "-320px", ty: "-170px", rot: "-28deg" },
    { text: "gn", tx: "320px", ty: "-150px", rot: "26deg" },
    { text: "O", tx: "-280px", ty: "160px", rot: "-22deg" },
    { text: "ut", tx: "290px", ty: "180px", rot: "24deg" },
    { text: "↗", tx: "150px", ty: "-240px", rot: "35deg" },
    { text: "↙", tx: "-150px", ty: "240px", rot: "-35deg" },
    { text: "←", tx: "-360px", ty: "10px", rot: "-18deg" },
    { text: "→", tx: "360px", ty: "-10px", rot: "18deg" },
  ] as const;

  const signOutOverlayNode =
    signOutFx && typeof document !== "undefined"
      ? createPortal(
          <div
            aria-hidden="true"
            className="sc-signout-stage"
            style={
              {
                "--sc-so-dx": `${signOutFx.dx}px`,
                "--sc-so-dy": `${signOutFx.dy}px`,
              } as CSSProperties
            }
          >
            {signOutFx.stage === "move" ? (
              <div className="sc-signout-pill sc-signout-pill--moving">Sign Out</div>
            ) : signOutFx.role === "student" ? (
              <div className="sc-signout-blast">
                <span className="sc-signout-blast__ring" />
                <span className="sc-signout-blast__ring sc-signout-blast__ring--outer" />
                <span className="sc-signout-pill sc-signout-pill--blasting">Sign Out</span>
                {Array.from({ length: 20 }, (_, idx) => (
                  <span
                    key={idx}
                    className="sc-signout-blast__shard"
                    style={{ "--sc-shard-deg": `${idx * 18}deg` } as CSSProperties}
                  />
                ))}
              </div>
            ) : (
              <div className="sc-signout-multisplit">
                {teacherSplitPieces.map((piece, idx) => (
                  <span
                    key={idx}
                    className="sc-signout-multisplit__piece"
                    style={
                      {
                        "--sc-sp-tx": piece.tx,
                        "--sc-sp-ty": piece.ty,
                        "--sc-sp-rot": piece.rot,
                      } as CSSProperties
                    }
                  >
                    {piece.text}
                  </span>
                ))}
              </div>
            )}
          </div>,
          document.body,
        )
      : null;

  if (isFullPageAuth) {
    return (
      <>
        {signOutOverlayNode}
        <main className="sc-fullpage-main">{children}</main>
      </>
    );
  }

  const navItems: NavItem[] = !user
    ? [
        { href: "/explore", label: "Explore" },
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
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#1d9bf0] align-middle text-[10px] font-extrabold text-white"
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

  return (
    <div ref={appLayoutRef} className="app-layout">
      <div className="sc-global-cosmic-bg" aria-hidden="true">
        <CosmicDotCanvas count={260} className="sc-global-cosmic-bg__scene" />
      </div>
      <SplashIntro />
      <ThemeWaveTransition />
      {signOutOverlayNode}

      <main className="app-main sc-stage w-full">
        <header
          className="sc-topbar sc-glass mb-3 rounded-2xl border border-[var(--border)] sm:mb-4"
          style={{ paddingInline: "0.9rem", paddingBlock: "0.55rem", gap: "0.5rem" }}
        >
          <div className="sc-topbar__title flex min-w-0 items-center gap-2 sm:gap-3">
            <Link
              href="/"
              title="CampusArc — AI-Powered Academic Collaboration"
              className="group inline-flex min-w-0 items-center gap-2 text-[1.02rem] font-bold tracking-[-0.015em] text-inherit no-underline transition-opacity duration-150 hover:opacity-90 hover:no-underline"
            >
              <Image
                src="/images/campus-crest.png"
                alt="CampusArc logo"
                width={32}
                height={32}
                priority
                className="shrink-0 rounded-lg object-cover ring-1 ring-[var(--border)] transition-transform duration-200 group-hover:scale-[1.04]"
              />
              <span className="truncate">CampusArc</span>
            </Link>
            {user ? (
              isTeacherDisplay ? (
                <span className="badge badge--ok hidden shrink-0 items-center sm:inline-flex">
                  TEACHER
                  {renderVerifiedBlueTick()}
                </span>
              ) : (
                <span className="badge badge--ok hidden shrink-0 sm:inline-flex">
                  {user.role.toUpperCase()}
                </span>
              )
            ) : null}
          </div>
          <div className="sc-topbar__actions flex shrink-0 items-center gap-1.5 sm:gap-2">
            {user ? (
              <>
                <div className="relative flex items-center gap-1.5 sm:gap-2">
                  {!user.id.startsWith("preview-") && (
                    <button
                      type="button"
                      aria-label="Open CampusArc AI"
                      aria-haspopup="dialog"
                      aria-expanded={aiOpen}
                      title="CampusArc AI — Chat & Live Voice"
                      className="btn btn--secondary inline-flex min-h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold tracking-[0.01em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)] sm:px-3"
                      onClick={() => openAiAssistant({ mode: "general" })}
                    >
                      <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>AI</span>
                    </button>
                  )}
                  <Popover
                    open={notifMenuOpen}
                    onOpenChange={(nextOpen) => {
                      setProfileMenuOpen(false);
                      setNotifMenuOpen(nextOpen);
                      if (nextOpen && user && !user.id.startsWith("preview-")) {
                        void queryClient.invalidateQueries({
                          queryKey: queryKeys.notifications(false, 100),
                        });
                      }
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-label="Notifications"
                        className="btn btn--secondary inline-flex min-h-9 min-w-9 items-center justify-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold"
                      >
                        <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
                        {unreadCount > 0 ? (
                          <span className="badge badge--ok min-h-[18px] rounded-full px-1.5 text-[0.7rem] font-bold">
                            {unreadCount}
                          </span>
                        ) : null}
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      role="dialog"
                      aria-label="Notifications"
                      className="w-[min(360px,calc(100vw-1.5rem))] max-h-[420px] p-3 gap-2"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border)]">
                        <strong className="text-sm font-semibold">
                          Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
                        </strong>
                        <span className="muted text-xs">Click to open</span>
                      </div>

                      <div className="stack gap-1.5 overflow-y-auto max-h-[330px] pr-0.5">
                        {notifLoading ? (
                          <p className="muted m-0 py-2 text-xs">Loading notifications...</p>
                        ) : recentNotifications.length === 0 ? (
                          <p className="muted m-0 py-2 text-xs">No notifications right now.</p>
                        ) : (
                          recentNotifications.map((n) => (
                            <button
                              key={n.id}
                              type="button"
                              className={`list-item flex flex-col w-full text-left cursor-pointer px-3 py-2.5 gap-1 text-xs transition-transform duration-150 hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                                n.readAt === null
                                  ? "border-l-[3px] border-l-[var(--accent)] border-[var(--border-strong,var(--border))]"
                                  : "border-[var(--border)] opacity-90"
                              }`}
                              onClick={() => void handleNotificationClick(n)}
                            >
                              <div className="flex items-center justify-between gap-2 w-full">
                                <strong className="text-xs font-semibold truncate">{n.title}</strong>
                                {n.readAt === null ? (
                                  <span
                                    aria-label="Unread"
                                    className="badge badge--ok min-h-[16px] shrink-0 rounded-full px-1.5 py-0 text-[0.62rem] font-bold"
                                  >
                                    New
                                  </span>
                                ) : null}
                              </div>
                              <div className="muted text-[0.74rem] leading-snug line-clamp-2">
                                {n.body}
                              </div>
                              <span className="muted text-[0.68rem] opacity-80">
                                {new Date(n.createdAt).toLocaleString()}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>

                  <Popover
                    open={profileMenuOpen}
                    onOpenChange={(nextOpen) => {
                      setNotifMenuOpen(false);
                      setProfileMenuOpen(nextOpen);
                    }}
                  >
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        aria-haspopup="menu"
                        aria-label={`Account menu for ${user.name || user.email}`}
                        className="btn btn--secondary inline-flex min-h-9 max-w-[160px] items-center gap-1.5 rounded-full py-1 pl-1.5 pr-2.5 sm:max-w-[220px] sm:gap-2"
                      >
                        {user.photoUrl ? (
                          <Image
                            src={user.photoUrl}
                            alt={user.name}
                            width={26}
                            height={26}
                            unoptimized
                            referrerPolicy="no-referrer"
                            className="shrink-0 rounded-full object-cover border border-[var(--border)]"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="sc-avatar-fallback inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-xs font-bold"
                          >
                            {(user.name || user.email || "U").slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span className="hidden truncate text-[0.82rem] font-semibold sm:inline sm:text-[0.84rem]">
                          {user.name || user.email}
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 shrink-0 opacity-85 transition-transform duration-200 ${
                            profileMenuOpen ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent role="menu" className="w-[208px] p-2 gap-1">
                      <Link
                        role="menuitem"
                        href="/profile"
                        className="btn btn--ghost inline-flex w-full items-center justify-start gap-2.5 rounded-xl px-3 py-2 text-sm"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <User className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>Profile</span>
                      </Link>
                      <Link
                        role="menuitem"
                        href="/settings"
                        className="btn btn--ghost inline-flex w-full items-center justify-start gap-2.5 rounded-xl px-3 py-2 text-sm"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <Settings className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
                        <span>Settings</span>
                      </Link>
                      <hr className="my-1 border-0 border-t border-[var(--border)]" />
                      <button
                        type="button"
                        role="menuitem"
                        className="btn btn--danger inline-flex w-full items-center justify-start gap-2.5 rounded-xl px-3 py-2 text-sm"
                        onClick={(e) => void handleSignOut(e)}
                      >
                        <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Sign Out</span>
                      </button>
                    </PopoverContent>
                  </Popover>
                </div>
              </>
            ) : (
              <Link
                href="/signin"
                className="btn sc-btn-primary inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-4 py-1.5 text-[0.86rem] font-semibold"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </header>
        <RouteTransitionStage>{children}</RouteTransitionStage>
      </main>
      <LiquidGlassBottomNav items={navItems} />
      {user && !user.id.startsWith("preview-") && (
        <AiAssistantModal
          open={aiOpen}
          onOpenChange={setAiOpen}
          mode={aiMode}
          startLive={aiStartLive}
          {...(aiClassId ? { classId: aiClassId } : {})}
          {...(aiStarter ? { starterPrompt: aiStarter } : {})}
        />
      )}
    </div>
  );
}
