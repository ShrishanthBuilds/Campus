"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { LoadingScreen } from "../components/LoadingScreen";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { fetchCurrentUser } from "../lib/api";

export default function HomePage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    async function loadHome() {
      const result = await fetchCurrentUser();
      if (!active) return;
      const nextUser = result.ok ? result.data.user : null;
      setUser(nextUser);
      setLoading(false);
      if (nextUser === null) {
        router.replace("/explore");
      }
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
  }, [router]);

  if (loading || user === null) {
    return <LoadingScreen />;
  }

  return <RoleHeroBanner role={user?.role ?? "guest"} userName={user?.name ?? "Guest"} userId={user?.id} />;
}
