"use client";

import { useQuery } from "@tanstack/react-query";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { ExploreMindMap } from "../../components/explore/ExploreMindMap";
import { fetchCurrentUser } from "../../lib/api";
import { queryKeys } from "../../lib/query-client";

export default function ExplorePage() {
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

  return (
    <div
      style={{
        minHeight: "calc(100dvh - 10.5rem)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <ExploreMindMap signedIn={Boolean(user)} />
    </div>
  );
}
