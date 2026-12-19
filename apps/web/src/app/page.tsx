"use client";

import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { LoadingScreen } from "../components/LoadingScreen";
import { RoleHeroBanner } from "../components/RoleHeroBanner";
import { fetchCurrentUser } from "../lib/api";
import { queryKeys } from "../lib/query-client";

export default function HomePage() {
  const router = useRouter();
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
  const loading = authQuery.isPending;

  useEffect(() => {
    if (!loading && user === null) {
      router.replace("/explore");
    }
  }, [loading, user, router]);

  useEffect(() => {
    const onRoleSync = () => {
      void authQuery.refetch();
    };
    window.addEventListener("sc-role-synced", onRoleSync);
    window.addEventListener("sc-auth-changed", onRoleSync);
    return () => {
      window.removeEventListener("sc-role-synced", onRoleSync);
      window.removeEventListener("sc-auth-changed", onRoleSync);
    };
  }, [authQuery]);

  if (loading || user === null) {
    return <LoadingScreen />;
  }

  return <RoleHeroBanner role={user.role} userName={user.name} userId={user.id} />;
}
