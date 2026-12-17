"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { AuthenticatedUser, NotificationDto } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchNotifications, markNotificationRead } from "../../lib/api";
import { resolveNotificationHref } from "../../lib/notification-nav";
import { EnsureQueryProvider, queryKeys } from "../../lib/query-client";

const PREVIEW_NOTIFICATIONS: NotificationDto[] = [
  {
    id: "preview-notif-1",
    userId: "preview",
    type: "event_reminder",
    title: "AIML Department Technical Symposium",
    body: "Starts Dec 10 at 09:30 AM. Please bring your College ID Card and Laptop.",
    branchId: null,
    semesterId: null,
    sectionId: null,
    eventId: null,
    readAt: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 30).toISOString(),
  },
  {
    id: "preview-notif-2",
    userId: "preview",
    type: "timetable_change",
    title: "Class Schedule Synced",
    body: "Your Monday – Saturday class schedule has been updated for this semester.",
    branchId: null,
    semesterId: null,
    sectionId: null,
    eventId: null,
    readAt: null,
    createdAt: new Date(Date.now() - 1000 * 60 * 120).toISOString(),
  },
];

function NotificationsPageContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [previewReads, setPreviewReads] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const authQuery = useQuery({
    queryKey: queryKeys.authMe,
    queryFn: async (): Promise<AuthenticatedUser | null> => {
      const meRes = await fetchCurrentUser();
      return meRes.ok ? meRes.data.user : null;
    },
    staleTime: 6_000,
    retry: false,
  });

  const user = authQuery.data ?? null;
  const isPreview = Boolean(user?.id.startsWith("preview-"));

  const notifsQuery = useQuery({
    queryKey: queryKeys.notifications(false, 100),
    enabled: Boolean(user && !isPreview),
    queryFn: async () => {
      const nRes = await fetchNotifications(false, 100);
      if (nRes.ok) return nRes.data;
      if (nRes.error.code === "UNAUTHORIZED") {
        return { notifications: [] as NotificationDto[], unreadCount: 0 };
      }
      throw new Error(nRes.error.message);
    },
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.notificationsAll });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("sc-notifications-changed"));
      }
    },
    onError: (err) => {
      setActionError(err instanceof Error ? err.message : "Unable to update notification.");
    },
  });

  const notifications: NotificationDto[] = isPreview
    ? PREVIEW_NOTIFICATIONS.map((item) => ({
        ...item,
        readAt: previewReads[item.id] ?? item.readAt,
      }))
    : (notifsQuery.data?.notifications ?? []);

  const unreadCount = isPreview
    ? notifications.filter((n) => n.readAt === null).length
    : (notifsQuery.data?.unreadCount ?? 0);

  async function handleNotificationClick(n: NotificationDto) {
    setActionError(null);
    if (n.readAt === null && user && !isPreview) {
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
      await markReadMutation.mutateAsync(n.id);
    } else if (n.readAt === null && isPreview) {
      setPreviewReads((prev) => ({ ...prev, [n.id]: new Date().toISOString() }));
    }
    router.push(resolveNotificationHref(n));
  }

  if (authQuery.isLoading || (user && !isPreview && notifsQuery.isLoading)) {
    return (
      <section className="card">
        <p className="muted">Loading notifications...</p>
      </section>
    );
  }

  if (!user) {
    return (
      <section className="card stack">
        <h1 className="card__title">Sign in required</h1>
        <p className="muted">Sign in to view your notifications.</p>
        <div>
          <Link href="/signin?next=/notifications" className="btn sc-btn-primary">
            Sign In
          </Link>
        </div>
      </section>
    );
  }

  const errorMessage =
    actionError ?? (notifsQuery.error instanceof Error ? notifsQuery.error.message : null);

  return (
    <div className="stack">
      <section className="card">
        <div
          className="row"
          style={{ justifyContent: "space-between", flexWrap: "wrap", alignItems: "center" }}
        >
          <div className="row" style={{ alignItems: "center", gap: "0.5rem" }}>
            <h1 className="card__title" style={{ margin: 0 }}>
              Notifications
            </h1>
            <span className="badge badge--ok">{unreadCount} unread</span>
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Clicking a notification automatically marks it read and opens its workspace
          </span>
        </div>

        {errorMessage && (
          <p className="error" style={{ marginTop: "0.65rem" }}>
            {errorMessage}
          </p>
        )}

        <div
          className="stack"
          style={{
            marginTop: "0.85rem",
            maxHeight: "66vh",
            overflowY: "auto",
            paddingRight: "0.2rem",
          }}
        >
          {notifications.length === 0 ? (
            <p className="muted" style={{ fontSize: "0.85rem" }}>
              No notifications yet. You are completely caught up.
            </p>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                className="list-item stack"
                onClick={() => void handleNotificationClick(n)}
                style={{
                  textAlign: "left",
                  width: "100%",
                  cursor: "pointer",
                  padding: "0.65rem 0.85rem",
                  borderColor: n.readAt === null ? "rgba(20, 184, 166, 0.45)" : undefined,
                  background: n.readAt === null ? "rgba(20, 184, 166, 0.08)" : undefined,
                }}
              >
                <div className="row" style={{ justifyContent: "space-between", gap: "0.6rem" }}>
                  <strong style={{ fontSize: "0.9rem" }}>{n.title}</strong>
                  <span className="muted" style={{ fontSize: "0.72rem", flexShrink: 0 }}>
                    {new Date(n.createdAt).toLocaleString()}
                  </span>
                </div>
                <p style={{ margin: "0.25rem 0 0", fontSize: "0.82rem" }}>{n.body}</p>
              </button>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

export default function NotificationsPage() {
  return (
    <EnsureQueryProvider>
      <NotificationsPageContent />
    </EnsureQueryProvider>
  );
}
