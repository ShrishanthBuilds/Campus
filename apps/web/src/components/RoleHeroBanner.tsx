"use client";

import type { UserRole } from "@smartcampus/contracts";

type HeroRoleKey = "admin" | "hod" | "teacher" | "cr" | "student";

interface HeroConfig {
  readonly roleTitle: string;
  readonly tagline: string;
}

const ROLE_HERO_CONFIG: Record<HeroRoleKey, HeroConfig> = {
  admin: {
    roleTitle: "Admin",
    tagline: "Manage campus users, AI providers, and platform operations in one place.",
  },
  hod: {
    roleTitle: "HOD",
    tagline: "Oversee department events, associations, and faculty approvals effortlessly.",
  },
  teacher: {
    roleTitle: "Teacher",
    tagline: "Share academic notes, manage your classes, and track student approvals.",
  },
  cr: {
    roleTitle: "CR",
    tagline: "Coordinate your class timetable, notes, and campus event updates.",
  },
  student: {
    roleTitle: "Student",
    tagline: "Access your class notes, timetable, events, and AI assistant anytime.",
  },
};

function resolveHeroRole(role: UserRole): HeroRoleKey {
  if (role === "admin" || role === "hod" || role === "teacher" || role === "cr") {
    return role;
  }
  return "student";
}

export function RoleHeroBanner({
  role,
  userName,
}: {
  readonly role: UserRole;
  readonly userName?: string;
  readonly userId?: string;
}) {
  const heroKey = resolveHeroRole(role);
  const config = ROLE_HERO_CONFIG[heroKey];
  const cleanName = userName?.trim();

  return (
    <section className="sc-role-hero sc-enter">
      <div className="sc-role-hero__content">
        <h1 className="sc-role-hero__title">
          Welcome {cleanName || config.roleTitle}
        </h1>
        <p className="sc-role-hero__line" style={{ marginTop: "0.5rem", opacity: 0.85 }}>
          {config.tagline}
        </p>
      </div>
    </section>
  );
}
