"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { fetchCurrentUser } from "../lib/api";
import { LoadingScreen } from "../components/LoadingScreen";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { TiltCard } from "../components/TiltCard";
import { DEMO_CLASSES, DEMO_EVENTS, DEMO_NOTES } from "../lib/demo-data";
import { useParallax } from "../lib/useParallax";
import { useContainerReveal } from "../lib/useReveal";

export default function HomePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const containerRef = useContainerReveal(loading);
  const parallaxRef = useParallax<HTMLDivElement>();

  useEffect(() => {
    let active = true;
    async function loadHome() {
      const result = await fetchCurrentUser();
      if (!active) return;
      setUser(result.ok ? result.data.user : null);
      setLoading(false);
    }
    void loadHome();
    const onRoleSync = () => void loadHome();
    window.addEventListener("sc-role-synced", onRoleSync);
    window.addEventListener("sc-auth-changed", onRoleSync);
    return () => {
      active = false;
      window.removeEventListener("sc-role-synced", onRoleSync);
      window.removeEventListener("sc-auth-changed", onRoleSync);
    };
  }, []);

  if (loading) {
    return <LoadingScreen />;
  }

  if (user === null) {
    return (
      <div className="stack" ref={containerRef}>
        <div ref={parallaxRef} className="sc-parallax">
          <TiltCard className="card sc-hero-card sc-enter" floatIdle>
            <div
              className="row sc-tilt__layer"
              style={{ justifyContent: "space-between", alignItems: "center" }}
            >
              <div className="sc-auth-brand">
                <img
                  src="/images/logo-mark.png"
                  alt="Campus logo"
                  width={44}
                  height={44}
                  style={{ objectFit: "cover", borderRadius: "10px", flexShrink: 0 }}
                />
                <div>
                  <h1 className="card__title" style={{ fontSize: "1.35rem", margin: 0 }}>
                    Campus
                  </h1>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    AI-Powered Collaboration · Live Timetable, Notes &amp; Events
                  </div>
                  <div
                    style={{
                      marginTop: "0.4rem",
                      fontSize: "0.76rem",
                      fontWeight: 400,
                      letterSpacing: "0.14em",
                      textTransform: "uppercase",
                      opacity: 0.78,
                    }}
                  >
                    THE BEST WAY TO PREDICT THE FUTURE IS TO INVENT IT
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
                Demo Classes &amp; Events
              </h2>
              <Link className="sc-text-btn" href="/classes">
                Classes →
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

  return <RoleHeroBanner role={user.role} userName={user.name} userId={user.id} />;
}
