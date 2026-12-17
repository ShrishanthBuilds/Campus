"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AuthenticatedUser, NotificationDto } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchNotifications, markNotificationRead } from "../../lib/api";
import { resolveNotificationHref } from "../../lib/notification-nav";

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

export default function NotificationsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const meRes = await fetchCurrentUser();
    if (!meRes.ok) {
      setUser(null);
      setLoading(false);
      return;
    }
    const u = meRes.data.user;
    setUser(u);

    if (u.id.startsWith("preview-")) {
      setNotifications(PREVIEW_NOTIFICATIONS);
      setUnreadCount(PREVIEW_NOTIFICATIONS.filter((n) => n.readAt === null).length);
      setLoading(false);
      return;
    }

    const nRes = await fetchNotifications(false, 100);
    if (nRes.ok) {
      setNotifications(nRes.data.notifications);
      setUnreadCount(nRes.data.unreadCount);
    } else if (nRes.error.code === "UNAUTHORIZED") {
      setNotifications([]);
      setUnreadCount(0);
    } else {
      setError(nRes.error.message);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleNotificationClick(n: NotificationDto) {
    setError(null);
    if (n.readAt === null && user && !user.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, readAt: nowIso } : item)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      const res = await markNotificationRead(n.id);
      if (res.ok && typeof window !== "undefined") {
        window.dispatchEvent(new Event("sc-notifications-changed"));
      }
    } else if (n.readAt === null && user?.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((item) => (item.id === n.id ? { ...item, readAt: nowIso } : item)),
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    router.push(resolveNotificationHref(n));
  }

  if (loading) {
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

  return (
    <div className="stack" style={{ maxWidth: "480px", margin: "0 auto", gap: "0.55rem" }}>
      <section className="card stack" style={{ padding: "0.75rem 0.9rem", gap: "0.45rem" }}>
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <div>
            <h1 className="card__title" style={{ margin: 0, fontSize: "1.02rem" }}>
              Notifications ({unreadCount} unread)
            </h1>
          </div>
          <span className="muted" style={{ fontSize: "0.78rem" }}>
            Click a notification to open
          </span>
        </div>
        {error && (
          <p className="error-text" style={{ margin: 0 }}>
            {error}
          </p>
        )}
      </section>

      <section className="stack" style={{ gap: "0.45rem", maxHeight: "70vh", overflowY: "auto" }}>
        {notifications.length === 0 ? (
          <div className="card" style={{ padding: "0.75rem 0.9rem" }}>
            <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
              You&apos;re all caught up — no notifications right now.
            </p>
          </div>
        ) : (
          notifications.map((n) => (
            <button
              key={n.id}
              type="button"
              className="card"
              onClick={() => void handleNotificationClick(n)}
              style={{
                padding: "0.7rem 0.9rem",
                textAlign: "left",
                cursor: "pointer",
                width: "100%",
                borderColor: n.readAt === null ? "rgba(20, 184, 166, 0.45)" : undefined,
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}
              >
                <div>
                  <strong style={{ fontSize: "0.9rem" }}>{n.title}</strong>
                  <div className="muted" style={{ fontSize: "0.76rem" }}>
                    {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                {n.readAt === null ? (
                  <span
                    aria-label="Unread"
                    style={{
                      width: "9px",
                      height: "9px",
                      borderRadius: "999px",
                      background: "#14b8a6",
                      flexShrink: 0,
                    }}
                  />
                ) : null}
              </div>
              <p style={{ marginTop: "0.35rem", marginBottom: 0, fontSize: "0.84rem" }}>{n.body}</p>
            </button>
          ))
        )}
      </section>
    </div>
  );
}
