"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { AuthenticatedUser, NotificationDto } from "@smartcampus/contracts";
import {
  fetchCurrentUser,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "../../lib/api";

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
    title: "Class Timetable Synced",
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
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

    const nRes = await fetchNotifications(false, 50);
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

  async function handleMarkRead(id: string) {
    setError(null);
    if (user?.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, readAt: nowIso } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      setNotice("Notification marked as read.");
      return;
    }
    const res = await markNotificationRead(id);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sc-notifications-changed"));
    }
    setNotice("Notification marked as read.");
    await loadAll();
  }

  async function handleMarkAllRead() {
    setError(null);
    if (user?.id.startsWith("preview-")) {
      const nowIso = new Date().toISOString();
      setNotifications((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? nowIso })));
      setUnreadCount(0);
      setNotice("All notifications marked as read.");
      return;
    }
    const res = await markAllNotificationsRead();
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("sc-notifications-changed"));
    }
    setNotice("All notifications marked as read.");
    await loadAll();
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
        <p className="muted">
          Sign in to view your notifications and manage event reminder preferences.
        </p>
        <div>
          <Link href="/signin?next=/notifications" className="btn sc-btn-primary">
            Sign In
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div>
            <h1 className="card__title" style={{ margin: 0 }}>
              Notifications ({unreadCount} unread)
            </h1>
            <p className="muted" style={{ margin: 0 }}>
              Event reminders, timetable updates, and faculty instructions.
            </p>
          </div>
          {unreadCount > 0 && (
            <button type="button" className="btn btn--secondary" onClick={handleMarkAllRead}>
              Mark all read
            </button>
          )}
        </div>
        {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
        {error && (
          <p className="error-text" style={{ margin: 0 }}>
            {error}
          </p>
        )}
      </section>

      <section className="stack">
        {notifications.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              You&apos;re all caught up — no notifications right now.
            </p>
          </div>
        ) : (
          notifications.map((n) => (
            <div key={n.id} className="card">
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "0.75rem" }}
              >
                <div>
                  <strong>{n.title}</strong>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    {n.type} · {new Date(n.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="row">
                  {n.readAt === null ? (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => handleMarkRead(n.id)}
                    >
                      Mark read
                    </button>
                  ) : (
                    <span className="badge badge--ok">Read</span>
                  )}
                </div>
              </div>
              <p style={{ marginTop: "0.5rem", marginBottom: 0 }}>{n.body}</p>
            </div>
          ))
        )}
      </section>
    </div>
  );
}
