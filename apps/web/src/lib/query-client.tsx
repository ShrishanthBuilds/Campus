"use client";

import { QueryClient, QueryClientContext, QueryClientProvider } from "@tanstack/react-query";
import { useContext, useState, type ReactNode } from "react";

export function createSmartCampusQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
      mutations: {
        retry: 0,
      },
    },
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
  const [queryClient] = useState(() => createSmartCampusQueryClient());
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
