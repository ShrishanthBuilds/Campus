"use client";

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { getTierProfile, onTierChange, type PerfTier } from "./perf-tier";
import { hasActiveErrorBoundary } from "./chunk-recovery";

function buildDefaultOptions(tier: PerfTier) {
  const profile = getTierProfile(tier);
  return {
    queries: {
      staleTime: profile.queryStaleTimeMs,
      gcTime: profile.queryGcTimeMs,
      refetchOnWindowFocus: profile.refetchOnWindowFocus,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  };
}

export function createSmartCampusQueryClient(tier?: PerfTier): QueryClient {
  return new QueryClient({
    defaultOptions: buildDefaultOptions(tier ?? (typeof document === "undefined" ? "mid" : getTierProfile().tier)),
  });
}

export const queryKeys = {
  authMe: ["auth", "me"] as const,
  notifications: (unreadOnly: boolean, limit: number) =>
    ["notifications", { unreadOnly, limit }] as const,
  notificationsAll: ["notifications"] as const,
  classes: ["classes"] as const,
  classMessages: (classId: string) => ["classes", classId, "messages"] as const,
  classEvents: (classId: string) => ["classes", classId, "events"] as const,
  classNotes: (classId: string) => ["classes", classId, "notes"] as const,
  catalog: ["onboarding", "catalog"] as const,
  timetable: ["timetable"] as const,
  assignments: ["assignments"] as const,
  events: ["events"] as const,
  notes: (params?: Record<string, unknown>) => ["notes", params ?? {}] as const,
  friends: ["friends"] as const,
  approvals: ["approvals"] as const,
};

/**
 * Ensures a QueryClientProvider is available in both full App Router trees (RootLayout)
 * and isolated Vitest component renders.
 */
export function EnsureQueryProvider({ children }: { readonly children: ReactNode }) {
  const existingClient = useContext(QueryClientContext);
  const [fallbackClient] = useState(() => (existingClient ? null : createSmartCampusQueryClient()));

  if (existingClient || !fallbackClient) {
    return <>{children}</>;
  }
  return <QueryClientProvider client={fallbackClient}>{children}</QueryClientProvider>;
}

export function SmartCampusQueryProvider({ children }: { readonly children: ReactNode }) {
  const [queryClient] = useState(() => createSmartCampusQueryClient("mid"));

  useEffect(() => {
    const applyTier = (tier: PerfTier) => {
      queryClient.setDefaultOptions(buildDefaultOptions(tier));
      if (tier === "low") {
        // Release unused cached pages immediately when running on low-RAM devices.
        queryClient.removeQueries({ type: "inactive" });
      }
    };

    applyTier(getTierProfile().tier);
    const unsub = onTierChange(applyTier);

    // Clear one-shot chunk-recovery guard after a stable mounted render.
    const reloadTimer = window.setTimeout(() => {
      if (hasActiveErrorBoundary()) return;
      try {
        window.sessionStorage.removeItem("sc_chunk_reload_attempted");
      } catch {
        // Ignore storage access errors in restricted privacy modes
      }
    }, 1500);

    return () => {
      unsub();
      window.clearTimeout(reloadTimer);
    };
  }, [queryClient]);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
