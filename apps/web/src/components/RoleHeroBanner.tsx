"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { ClassRoomDto, UserRole } from "@smartcampus/contracts";
import { fetchClasses } from "../lib/api";

type HeroRoleKey = "admin" | "teacher" | "cr" | "student";

const ROLE_HERO_CONFIG: Record<HeroRoleKey, { readonly roleTitle: string }> = {
  admin: { roleTitle: "Admin" },
  teacher: { roleTitle: "Teacher" },
  cr: { roleTitle: "CR" },
  student: { roleTitle: "Student" },
};

function resolveHeroRole(role: UserRole): HeroRoleKey {
  if (role === "admin" || role === "teacher" || role === "cr") {
    return role;
  }
  return "student";
}

export function RoleHeroBanner({
  role,
  userName,
  userId,
}: {
  readonly role: UserRole;
  readonly userName?: string;
  readonly userId?: string;
}) {
  const heroKey = resolveHeroRole(role);
  const config = ROLE_HERO_CONFIG[heroKey];
  const cleanName = userName?.trim();
  const showClassCard = role === "student" || role === "cr" || role === "teacher";

  const [joinedClasses, setJoinedClasses] = useState<readonly ClassRoomDto[]>([]);
  const [slotReady, setSlotReady] = useState(!showClassCard);

  useEffect(() => {
    if (!showClassCard) return;
    let active = true;

    async function loadLiveClass() {
      if (userId && !userId.startsWith("preview-")) {
        const clsRes = await fetchClasses();
        if (!active) return;
        if (clsRes.ok && Array.isArray(clsRes.data.classes)) {
          setJoinedClasses(clsRes.data.classes);
        }
        setSlotReady(true);
        return;
      }

      if (!active) return;
      setSlotReady(true);
    }

    void loadLiveClass();
    const timer = window.setInterval(() => {
      void loadLiveClass();
    }, 30_000);
    const onWorkspaceRefresh = () => {
      void loadLiveClass();
    };
    window.addEventListener("sc-workspace-refresh", onWorkspaceRefresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("sc-workspace-refresh", onWorkspaceRefresh);
    };
  }, [role, userId, showClassCard]);

  return (
    <section className="sc-role-hero sc-enter">
      <div className="sc-role-hero__content">
        <h1 className="sc-role-hero__title">Welcome back, {cleanName || config.roleTitle}</h1>
        <p
          className="sc-role-hero__quote"
          style={{
            marginTop: "0.9rem",
            marginBottom: "0.5rem",
            fontSize: "0.9rem",
            fontWeight: 400,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            opacity: 0.84,
            lineHeight: 1.6,
            maxWidth: "40rem",
            marginLeft: "auto",
            marginRight: "auto",
          }}
        >
          THE BEST WAY TO PREDICT THE FUTURE IS TO INVENT IT
        </p>

        {showClassCard && slotReady ? (
          <div
            className="sc-role-hero__note-card"
            aria-label="Joined classes overview"
            style={{
              width: "100%",
              maxWidth: "460px",
              padding: "0.65rem 0.9rem",
              textAlign: "left",
              marginTop: "0.4rem",
            }}
            }}
          >
            <div
              className="row"
              style={{
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              <div className="row" style={{ alignItems: "center", gap: "0.45rem" }}>
                <span
                  className="badge badge--ok"
                  style={{ fontSize: "0.72rem", letterSpacing: "0.03em" }}
                >
                  {role === "teacher" ? "MY CLASSES" : "JOINED CLASSES"}
                </span>
                <span style={{ fontSize: "0.84rem", fontWeight: 700 }}>
                  {joinedClasses.length} {joinedClasses.length === 1 ? "Class" : "Classes"}
                </span>
              </div>
              <Link href="/classes" className="sc-text-btn" style={{ fontSize: "0.82rem" }}>
                All Classes →
              </Link>
            </div>

            {joinedClasses.length > 0 ? (
              <div
                className="row"
                style={{
                  gap: "0.45rem",
                  flexWrap: "wrap",
                  marginTop: "0.65rem",
                }}
              >
                {joinedClasses.map((cls) => (
                  <Link
                    key={cls.id}
                    href={`/classes?classId=${encodeURIComponent(cls.id)}`}
                    className="btn btn--secondary"
                    style={{
                      padding: "0.38rem 0.8rem",
                      fontSize: "0.84rem",
                      fontWeight: 600,
                      borderRadius: "9999px",
                      textDecoration: "none",
                    }}
                  >
                    {cls.name}
                  </Link>
                ))}
              </div>
            ) : (
              <div className="muted" style={{ fontSize: "0.84rem", marginTop: "0.45rem" }}>
                No classes joined yet. Open{" "}
                <Link href="/classes" className="sc-text-btn" style={{ fontSize: "0.84rem" }}>
                  Classes
                </Link>{" "}
                to join or create a class.
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
