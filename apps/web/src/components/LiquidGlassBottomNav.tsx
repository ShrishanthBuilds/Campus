"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

export interface LiquidNavItem {
  readonly href: string;
  readonly label: string;
  readonly badge?: number;
}

const DEFAULT_TABS: readonly LiquidNavItem[] = [
  { href: "/", label: "Home" },
  { href: "/notes", label: "Notes" },
  { href: "/events", label: "Events" },
  { href: "/timetable", label: "Timetable" },
  { href: "/profile", label: "Profile" },
  { href: "/settings", label: "Settings" },
];

function NavIcon({ href }: { readonly href: string }) {
  const props = {
    width: 19,
    height: 19,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  if (href === "/") {
    return (
      <svg {...props}>
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V20h5v-6h4v6h5V9.5" />
      </svg>
    );
  }
  if (href === "/notes") {
    return (
      <svg {...props}>
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    );
  }
  if (href === "/events") {
    return (
      <svg {...props}>
        <path d="M12 2l2.4 5 5.6.8-4 3.9.9 5.5L12 14.6 7.1 17.2l.9-5.5-4-3.9 5.6-.8z" />
      </svg>
    );
  }
  if (href === "/timetable") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15.5 14" />
      </svg>
    );
  }
  if (href === "/assignments") {
    return (
      <svg {...props}>
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    );
  }
  if (href === "/approvals") {
    return (
      <svg {...props}>
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M9 12l2 2 4-4" />
      </svg>
    );
  }
  if (href === "/associations") {
    return (
      <svg {...props}>
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
      </svg>
    );
  }
  if (href === "/assistant") {
    return (
      <svg {...props}>
        <path d="M12 3l1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8z" />
        <path d="M5 19l.8 1.8L7.5 21l-1.7.8L5 23l-.8-1.2L2.5 21l1.7-.2z" />
      </svg>
    );
  }
  if (href === "/notifications") {
    return (
      <svg {...props}>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    );
  }
  if (href === "/admin/users") {
    return (
      <svg {...props}>
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
        <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      </svg>
    );
  }
  if (href === "/admin/whatsapp") {
    return (
      <svg {...props}>
        <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
      </svg>
    );
  }
  if (href === "/signin") {
    return (
      <svg {...props}>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <polyline points="10 17 15 12 10 7" />
        <line x1="15" y1="12" x2="3" y2="12" />
      </svg>
    );
  }
  if (href === "/profile") {
    return (
      <svg {...props}>
        <circle cx="12" cy="8" r="4" />
        <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.4 1.09H21a2 2 0 1 1 0 4h-.09c-.66.08-1.2.52-1.51 1.1z" />
    </svg>
  );
}

function resolveTabIndex(items: readonly LiquidNavItem[], pathname: string): number {
  const exact = items.findIndex((t) =>
    t.href === "/" ? pathname === "/" : pathname.startsWith(t.href),
  );
  return exact >= 0 ? exact : 0;
}

/**
 * Interactive "Liquid Glass" bottom dock navigation bar with 0ms instant
 * pointer tracking and refractive liquid glass droplet.
 */
export function LiquidGlassBottomNav({
  items = DEFAULT_TABS,
}: {
  readonly items?: readonly LiquidNavItem[];
}) {
  const pathname = usePathname();
  const safeItems = items.length > 0 ? items : DEFAULT_TABS;
  const activeRouteIndex = resolveTabIndex(safeItems, pathname);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const targetIndex =
    hoveredIndex !== null && hoveredIndex < safeItems.length ? hoveredIndex : activeRouteIndex;

  const trackRef = useRef<HTMLDivElement>(null);
  const dropletRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLAnchorElement>(null);
  const pendingPointerX = useRef<number | null>(null);
  const rafMoveId = useRef<number>(0);

  useEffect(() => {
    const el = activeItemRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "auto", inline: "center", block: "nearest" });
    }
  }, [activeRouteIndex]);

  useEffect(() => {
    return () => {
      if (rafMoveId.current) window.cancelAnimationFrame(rafMoveId.current);
    };
  }, []);

  useEffect(() => {
    if (hoveredIndex === null && dropletRef.current) {
      dropletRef.current.style.transition = "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)";
      dropletRef.current.style.transform = `translate3d(${activeRouteIndex * 100}%, 0, 0)`;
    }
  }, [activeRouteIndex, hoveredIndex]);

  function flushPointerMove() {
    rafMoveId.current = 0;
    const clientX = pendingPointerX.current;
    const track = trackRef.current;
    const droplet = dropletRef.current;
    if (clientX === null || !track || !droplet) return;

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const slotW = rect.width / safeItems.length;
    const rawX = clientX - rect.left - slotW * 0.5;
    const clampedX = Math.max(0, Math.min(rect.width - slotW, rawX));

    droplet.style.transition = "none";
    droplet.style.transform = `translate3d(${clampedX.toFixed(1)}px, 0, 0)`;

    const idx = Math.min(
      safeItems.length - 1,
      Math.max(0, Math.floor((clientX - rect.left) / slotW)),
    );
    setHoveredIndex((prev) => (prev === idx ? prev : idx));
  }

  function moveDropletToPointer(clientX: number) {
    pendingPointerX.current = clientX;
    if (!rafMoveId.current) {
      rafMoveId.current = window.requestAnimationFrame(flushPointerMove);
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    moveDropletToPointer(e.clientX);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    moveDropletToPointer(e.clientX);
  }

  function handlePointerLeave() {
    setHoveredIndex(null);
    if (dropletRef.current) {
      dropletRef.current.style.transition = "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)";
      dropletRef.current.style.transform = `translate3d(${activeRouteIndex * 100}%, 0, 0)`;
    }
  }

  return (
    <nav className="sc-liquid-nav-wrap" aria-label="Primary Navigation">
      <div className="sc-liquid-nav" onPointerLeave={handlePointerLeave}>
        <div
          ref={trackRef}
          className="sc-liquid-nav__track"
          onPointerMove={handlePointerMove}
          onPointerDown={handlePointerDown}
          style={{
            gridTemplateColumns: `repeat(${safeItems.length}, minmax(0, 1fr))`,
          }}
        >
          <div
            ref={dropletRef}
            className="sc-liquid-nav__droplet"
            style={{
              width: `${100 / safeItems.length}%`,
              transform: `translate3d(${activeRouteIndex * 100}%, 0, 0)`,
              transition: "none",
            }}
            aria-hidden="true"
          />
          {safeItems.map((tab, idx) => {
            const isActive = idx === targetIndex;
            return (
              <Link
                key={tab.href}
                ref={idx === activeRouteIndex ? activeItemRef : undefined}
                href={tab.href}
                className={`sc-liquid-nav__item ${isActive ? "is-active" : ""}`}
                onClick={() => setHoveredIndex(idx)}
              >
                <span className="sc-liquid-nav__icon">
                  <NavIcon href={tab.href} />
                </span>
                <span className="sc-liquid-nav__label">{tab.label}</span>
                {tab.badge !== undefined && tab.badge > 0 ? (
                  <span className="sc-liquid-nav__badge">{tab.badge}</span>
                ) : null}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
