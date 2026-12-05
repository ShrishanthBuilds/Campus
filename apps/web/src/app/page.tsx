"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  AuthenticatedUser,
  CurrentAndNextClassPayload,
  EventDto,
  LibraryResourceDto,
  NotificationDto,
} from "@smartcampus/contracts";
import {
  fetchCurrentAndNextClass,
  fetchCurrentUser,
  fetchEvents,
  fetchNotifications,
  fetchRelevantResources,
} from "../lib/api";
import { AdminHomeDashboard } from "../components/AdminHomeDashboard";
import { AnimatedCounter } from "../components/AnimatedCounter";
import { LoadingScreen } from "../components/LoadingScreen";
import { TiltCard } from "../components/TiltCard";
import { LazySceneHost } from "../components/three/LazySceneHost";
import { DEMO_CLASSES, DEMO_EVENTS, DEMO_NOTES } from "../lib/demo-data";
import { useParallax } from "../lib/useParallax";
import { useContainerReveal } from "../lib/useReveal";

export default function HomePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [nowClasses, setNowClasses] = useState<CurrentAndNextClassPayload | null>(null);
  const [events, setEvents] = useState<EventDto[]>([]);
  const [notes, setNotes] = useState<LibraryResourceDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useContainerReveal(loading);
  const parallaxRef = useParallax<HTMLDivElement>();

  useEffect(() => {
    let active = true;
    async function loadHome() {
      const result = await fetchCurrentUser();
      if (!active) return;
      if (!result.ok) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(result.data.user);
      const [ttRes, evRes, notesRes, notifRes] = await Promise.all([
        fetchCurrentAndNextClass(),
        fetchEvents({ limit: 4 }),
        fetchRelevantResources(),
        fetchNotifications(false, 4),
      ]);
      if (!active) return;
      if (ttRes.ok) setNowClasses(ttRes.data);
      if (evRes.ok) setEvents(evRes.data.events);
      if (notesRes.ok) setNotes(notesRes.data.relevant.slice(0, 4));
      if (notifRes.ok) {
        setNotifications(notifRes.data.notifications);
        setUnreadCount(notifRes.data.unreadCount);
      }
      setLoading(false);
    }
    void loadHome();
    const onRoleSync = () => void loadHome();
    window.addEventListener("sc-role-synced", onRoleSync);
    return () => {
      active = false;
      window.removeEventListener("sc-role-synced", onRoleSync);
    };
  }, []);

  if (loading) {
    return <LoadingScreen />;
  }

  if (user === null) {
    return (
      <div className="stack" ref={containerRef}>
        <div ref={parallaxRef} className="sc-parallax">
          <LazySceneHost
            scene="home"
            className="sc-scene-home"
            style={{ marginBottom: "0.9rem" }}
          />
          <TiltCard className="card sc-hero-card sc-enter" floatIdle>
            <div
              className="row sc-tilt__layer"
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <div className="sc-auth-brand">
                <div className="sc-brand-dot" aria-hidden="true">
                  S
                </div>
                <div>
                  <h1 className="card__title" style={{ fontSize: "1.35rem", margin: 0 }}>
                    SmartCampus AI
                  </h1>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    Demo Preview · Live Timetable, AI Notes &amp; Events
                  </div>
                </div>
              </div>
            </div>
          </TiltCard>
        </div>

        <div className="grid-2 sc-enter sc-enter--d1">
          <TiltCard className="card stack sc-hover-lift">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="card__title" style={{ margin: 0 }}>
                Demo Timetable
              </h2>
              <Link className="sc-text-btn" href="/timetable">
                Open →
              </Link>
            </div>
            {DEMO_CLASSES.slice(0, 2).map((c) => (
              <div
                key={c.id}
                className="list-item"
                style={{ borderLeft: `4px solid ${c.colorHex}` }}
              >
                <strong>{c.subject}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {c.day} · {c.time} · {c.teacher}
                </div>
              </div>
            ))}
          </TiltCard>

          <TiltCard className="card stack sc-hover-lift">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="card__title" style={{ margin: 0 }}>
                Demo Notes &amp; Events
              </h2>
              <Link className="sc-text-btn" href="/notes">
                Notes →
              </Link>
            </div>
            {DEMO_NOTES.slice(0, 1).map((n) => (
              <div key={n.id} className="list-item">
                <strong>{n.title}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {n.subject}
                </div>
              </div>
            ))}
            {DEMO_EVENTS.slice(0, 1).map((e) => (
              <div key={e.id} className="list-item">
                <strong>{e.title}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {e.type.toUpperCase()} · {e.location}
                </div>
              </div>
            ))}
          </TiltCard>
        </div>
      </div>
    );
  }

  if (user.role === "admin") {
    return <AdminHomeDashboard user={user} />;
  }

  const isStaff = user.role === "teacher" || user.role === "hod";
  const isStudent = user.role === "student" || user.role === "cr";

  if (isStudent) {
    const activeClasses = (nowClasses?.currentClass ? 1 : 0) + (nowClasses?.nextClass ? 1 : 0);
    return (
      <div className="stack" ref={containerRef}>
        <LazySceneHost scene="home" className="sc-scene-home" />
        <TiltCard className="card sc-enter sc-hover-lift">
          <div
            className="row sc-tilt__layer"
            style={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <div className="row" style={{ alignItems: "center" }}>
              {user.photoUrl ? (
                <img
                  className="avatar"
                  src={user.photoUrl}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                />
              ) : null}
              <div>
                <h1 className="card__title" style={{ margin: 0 }}>
                  {user.name}
                </h1>
                <div className="muted" style={{ fontSize: "0.85rem" }}>
                  {user.email} · {user.role.toUpperCase()}
                </div>
              </div>
            </div>
            {user.role === "cr" ? (
              <Link className="btn sc-btn-primary" href="/notes">
                Upload Class Notes
              </Link>
            ) : null}
          </div>
        </TiltCard>

        <section className="card sc-enter sc-enter--d1">
          <h2 className="card__title" style={{ marginTop: 0 }}>
            Your Academic Statistics
          </h2>
          <div className="sc-stat-grid">
            <Link href="/timetable" className="sc-stat-card">
              <div className="sc-stat-card__value">
                <AnimatedCounter value={activeClasses} />
              </div>
              <div className="sc-stat-card__label">Live / Upcoming Classes</div>
            </Link>
            <Link href="/events" className="sc-stat-card">
              <div className="sc-stat-card__value">
                <AnimatedCounter value={events.length} />
              </div>
              <div className="sc-stat-card__label">Upcoming Events</div>
            </Link>
            <Link href="/notes" className="sc-stat-card">
              <div className="sc-stat-card__value">
                <AnimatedCounter value={notes.length} />
              </div>
              <div className="sc-stat-card__label">Class Notes Available</div>
            </Link>
            <Link href="/notifications" className="sc-stat-card">
              <div className="sc-stat-card__value">
                <AnimatedCounter value={unreadCount} />
              </div>
              <div className="sc-stat-card__label">Unread Alerts</div>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="stack" ref={containerRef}>
      <LazySceneHost scene="home" className="sc-scene-home" />
      <TiltCard className="card sc-enter sc-hover-lift">
        <div
          className="row sc-tilt__layer"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div className="row" style={{ alignItems: "center" }}>
            {user.photoUrl ? (
              <img
                className="avatar"
                src={user.photoUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
              />
            ) : null}
            <div>
              <h1 className="card__title" style={{ margin: 0 }}>
                {user.name}
              </h1>
              <div className="muted" style={{ fontSize: "0.85rem" }}>
                {user.email}
              </div>
            </div>
          </div>
          {isStaff && (
            <div className="row">
              {user.role === "teacher" && (
                <Link className="btn sc-btn-primary" href="/notes">
                  Upload Notes
                </Link>
              )}
              <Link className="btn btn--secondary" href="/approvals">
                Approvals
              </Link>
              {user.role === "teacher" && (
                <Link className="btn btn--secondary" href="/onboarding#hod-request">
                  Request HOD
                </Link>
              )}
            </div>
          )}
        </div>
      </TiltCard>

      {/* MAIN FEATURE: Live Timetable */}
      <TiltCard className="card sc-hero-card sc-enter sc-enter--d1" floatIdle>
        <div
          className="row sc-tilt__layer"
          style={{ justifyContent: "space-between", alignItems: "center" }}
        >
          <div>
            <span className="badge badge--ok">Main Feature</span>
            <h2 className="card__title" style={{ margin: "0.35rem 0 0" }}>
              Live Timetable — Current &amp; Next Class
            </h2>
          </div>
          <Link className="btn btn--secondary" href="/timetable">
            Full Timetable →
          </Link>
        </div>
        <div className="grid-2" style={{ marginTop: "0.75rem" }}>
          <div className="list-item" style={{ borderLeft: "4px solid #1a73e8" }}>
            <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
              NOW
            </div>
            {nowClasses?.currentClass ? (
              <div>
                <strong>{nowClasses.currentClass.subject.name}</strong>
                <div className="muted" style={{ fontSize: "0.85rem" }}>
                  {nowClasses.currentClass.startsAt.slice(11, 16)} –{" "}
                  {nowClasses.currentClass.endsAt.slice(11, 16)}
                </div>
              </div>
            ) : (
              <div className="muted">No class right now</div>
            )}
          </div>
          <div className="list-item" style={{ borderLeft: "4px solid #1e8e3e" }}>
            <div className="muted" style={{ fontSize: "0.78rem", fontWeight: 600 }}>
              NEXT
            </div>
            {nowClasses?.nextClass ? (
              <div>
                <strong>{nowClasses.nextClass.subject.name}</strong>
                <div className="muted" style={{ fontSize: "0.85rem" }}>
                  {nowClasses.nextClass.startsAt.slice(11, 16)} –{" "}
                  {nowClasses.nextClass.endsAt.slice(11, 16)}
                </div>
              </div>
            ) : (
              <div className="muted">No upcoming class today</div>
            )}
          </div>
        </div>
      </TiltCard>

      {/* IMPORTANT & NEEDED FEATURES */}
      <div className="grid-2 sc-reveal">
        <TiltCard className="card sc-hover-lift">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <span className="badge badge--pending">Important</span>
              <h2 className="card__title" style={{ margin: "0.3rem 0 0" }}>
                Upcoming Events &amp; Exams
              </h2>
            </div>
            <Link className="sc-text-btn" href="/events">
              All events →
            </Link>
          </div>
          <div className="stack" style={{ marginTop: "0.75rem" }}>
            {events.length === 0 ? (
              <p className="muted">No active upcoming events.</p>
            ) : (
              events.slice(0, 3).map((ev) => (
                <div key={ev.id} className="list-item">
                  <div className="row" style={{ justifyContent: "space-between" }}>
                    <strong>{ev.title}</strong>
                    <span className="badge badge--ok">{ev.type}</span>
                  </div>
                  <div className="muted" style={{ fontSize: "0.83rem" }}>
                    {new Date(ev.startsAt).toLocaleString()}
                    {ev.location ? ` · ${ev.location}` : ""}
                  </div>
                </div>
              ))
            )}
          </div>
        </TiltCard>

        <TiltCard className="card sc-hover-lift">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <span className="badge badge--ok">Needed</span>
              <h2 className="card__title" style={{ margin: "0.3rem 0 0" }}>
                AI Notes &amp; Alerts
              </h2>
            </div>
            <Link className="sc-text-btn" href="/notes">
              Notes Library →
            </Link>
          </div>
          <div className="stack" style={{ marginTop: "0.75rem" }}>
            {notes.length === 0 ? (
              <p className="muted">No accepted notes yet for your scope.</p>
            ) : (
              notes.slice(0, 2).map((n) => (
                <div key={n.id} className="list-item">
                  <strong>{n.generatedName ?? n.originalName}</strong>
                  <div className="muted" style={{ fontSize: "0.83rem" }}>
                    {n.subjectName ?? "General"} · {n.category ?? "notes"}
                  </div>
                </div>
              ))
            )}
            {notifications.length > 0 && (
              <div className="list-item">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{notifications[0]!.title}</strong>
                  <Link className="sc-text-btn" href="/notifications">
                    Alerts →
                  </Link>
                </div>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {notifications[0]!.body}
                </div>
              </div>
            )}
          </div>
        </TiltCard>
      </div>
    </div>
  );
}
