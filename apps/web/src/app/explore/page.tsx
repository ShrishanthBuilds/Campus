"use client";

import { useEffect, useState } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { ExploreMindMap } from "../../components/explore/ExploreMindMap";
import { fetchCurrentUser } from "../../lib/api";

export default function ExplorePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);

  useEffect(() => {
    let active = true;
    void fetchCurrentUser().then((res) => {
      if (!active) return;
      setUser(res.ok ? res.data.user : null);
    });
    return () => {
      active = false;
    };
  }, []);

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
