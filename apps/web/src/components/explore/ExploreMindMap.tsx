"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  ClipboardList,
  GraduationCap,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";

export interface MindMapBranch {
  readonly id: string;
  readonly title: string;
  readonly summary: string;
  readonly buttonPrompt: string;
  readonly goalTitle: string;
  readonly goalRoute: string;
  readonly goalDescription: string;
  readonly steps: readonly string[];
  readonly permissions: string;
  readonly accent: string;
  readonly glowRgba: string;
}

export const EXPLORE_MINDMAP_BRANCHES: readonly MindMapBranch[] = [
  {
    id: "classroom",
    title: "Classroom Environment",
    summary:
      "Smartboard with active lecture timer, Teacher Podium, CR Desk, Student Seating Desks, and live Class Chat.",
    buttonPrompt: "Open Live Classroom",
    goalTitle: "Digital Class Room & Smartboard",
    goalRoute: "/classes",
    goalDescription:
      "Opens the class workspace directly inside Classroom view with active period countdown, pinned board notes, faculty podium, and seated members.",
    steps: [
      "Verify class membership or teacher role",
      "Sync real class schedule clock & pinned board items",
      "Redirect into live /classes Classroom workspace",
    ],
    permissions: "Teacher · CR · Joined Students",
    accent: "#2dd4bf",
    glowRgba: "rgba(45, 212, 191, 0.55)",
  },
  {
    id: "schedule",
    title: "Real Schedule & Auto Arrange",
    summary:
      "Scan timetable photos with AI, edit slot timings inline, run conflict-free Auto Arrange, and sync Home Up Next.",
    buttonPrompt: "Auto Arrange Schedule",
    goalTitle: "Conflict-Free Personal Schedule + Home Sync",
    goalRoute: "/schedule",
    goalDescription:
      "Compares your joined classes (and taught subjects for teachers), resolves batch overlaps with CSP, commits the plan, and updates Home UP NEXT.",
    steps: [
      "Load class schedules & subject assignments",
      "Run conflict-free Auto Arrange confirmation",
      "Commit plan & illuminate live Home schedule card",
    ],
    permissions: "All Roles (scoped by class / taught subjects)",
    accent: "#38bdf8",
    glowRgba: "rgba(56, 189, 248, 0.55)",
  },
  {
    id: "notes",
    title: "Notes Mind Map Library",
    summary:
      "Class-scoped subject & module mind map with << / >> stack pager, single-open accordion, Play preview, and Download.",
    buttonPrompt: "Play Note From Stack",
    goalTitle: "Inline Reader & Subject Mind Map",
    goalRoute: "/notes",
    goalDescription:
      "Expands the clicked subject branch, closes sibling branches smoothly, and previews PDFs or text in place without leaving Notes.",
    steps: [
      "Check class-level note visibility (fail-closed)",
      "Page through stacked notes with << / >>",
      "Stream preview inline or secure signed download",
    ],
    permissions: "Read: Joined Members · Upload: Teacher / CR",
    accent: "#a78bfa",
    glowRgba: "rgba(167, 139, 250, 0.55)",
  },
  {
    id: "assignments",
    title: "Assignments + AI Builder",
    summary:
      "Give assignments with private file attachments or draft via AI, and track live student completion counts.",
    buttonPrompt: "Make Assignment via AI",
    goalTitle: "Prefilled Give Assignment Form",
    goalRoute: "/classes",
    goalDescription:
      "Opens SmartCampus AI in Assignment Builder mode, generates a structured prompt + due date, and fills Give Assignment on one click.",
    steps: [
      "Launch AI Assignment Builder from Give Assignment",
      "Click 'Use in Give Assignment' to prefill fields",
      "Attach assignment file & notify enrolled students",
    ],
    permissions: "Create: Teacher & CR · Submit: Students",
    accent: "#fb923c",
    glowRgba: "rgba(251, 146, 60, 0.55)",
  },
  {
    id: "ai",
    title: "Permission-Gated Campus AI",
    summary:
      "Chat freely with Campus AI to query your classes or trigger real actions (events/assignments) bound strictly to your role.",
    buttonPrompt: "Ask AI to Create Event",
    goalTitle: "Authorized Event Creation or Polite Denial",
    goalRoute: "/classes",
    goalDescription:
      "Teachers/CRs create real events inside classes they manage with SSE student alerts; student write attempts are strictly blocked.",
    steps: [
      "Authenticate user & resolve managed classes",
      "Validate role capability & hidden daily threshold",
      "Execute scoped action or return permission denial",
    ],
    permissions: "Chat: All · Event/Assignment Actions: Teacher / CR",
    accent: "#34d399",
    glowRgba: "rgba(52, 211, 153, 0.55)",
  },
  {
    id: "notifications",
    title: "Live Class Alerts & Sections",
    summary:
      "SSE notification drawer marks alerts read automatically on click and deep-links straight to the right class section.",
    buttonPrompt: "Click Live Notification",
    goalTitle: "Auto-Read + Deep Destination Route",
    goalRoute: "/classes",
    goalDescription:
      "Marks the alert read in Postgres immediately (no manual button needed) and jumps straight to that class's event, schedule, or assignment.",
    steps: [
      "Receive real-time SSE event notification",
      "Click notification row -> auto-mark read",
      "Navigate cleanly to target class workspace",
    ],
    permissions: "Scoped per enrolled student / faculty",
    accent: "#f472b6",
    glowRgba: "rgba(244, 114, 182, 0.55)",
  },
];

function renderBranchIcon(id: string) {
  const cls = "h-4 w-4 shrink-0";
  switch (id) {
    case "classroom":
      return <GraduationCap className={cls} aria-hidden="true" />;
    case "schedule":
      return <Calendar className={cls} aria-hidden="true" />;
    case "notes":
      return <BookOpen className={cls} aria-hidden="true" />;
    case "assignments":
      return <ClipboardList className={cls} aria-hidden="true" />;
    case "ai":
      return <Sparkles className={cls} aria-hidden="true" />;
    default:
      return <Bell className={cls} aria-hidden="true" />;
  }
}

const HUB_POINT = { x: 132, y: 290 };
const GOAL_POINT = { x: 850, y: 290 };
const BRANCH_Y_COORDS = [56, 150, 244, 338, 432, 526] as const;

export function ExploreMindMap({ signedIn }: { readonly signedIn: boolean }) {
  const [activeId, setActiveId] = useState<string>(EXPLORE_MINDMAP_BRANCHES[0]!.id);
  const [pulseCount, setPulseCount] = useState(1);

  const activeBranch =
    EXPLORE_MINDMAP_BRANCHES.find((b) => b.id === activeId) ?? EXPLORE_MINDMAP_BRANCHES[0]!;

  function handleTriggerLightPath(branchId: string) {
    setActiveId(branchId);
    setPulseCount((c) => c + 1);
  }

  const targetHref = signedIn
    ? activeBranch.goalRoute
    : `/signin?next=${encodeURIComponent(activeBranch.goalRoute)}`;

  return (
    <section
      className="card stack"
      style={{ gap: "18px", padding: "20px" }}
      aria-label="Campus Book Interactive Capabilities Mind Map"
    >
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div className="stack" style={{ gap: "4px" }}>
          <span className="badge badge--ok" style={{ width: "fit-content" }}>
            Interactive Architecture Mind Map
          </span>
          <h2 className="card__title" style={{ margin: 0, fontSize: "1.22rem" }}>
            Explore Every Campus Book Flow Before You Sign In
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            Press <strong>&ldquo;What if user presses this button?&rdquo;</strong> on any branch to
            watch the glowing light path travel to its next redirecting goal.
          </p>
        </div>

        <button
          type="button"
          className="btn btn--secondary !min-h-9 !px-3 text-xs"
          onClick={() => {
            const idx = EXPLORE_MINDMAP_BRANCHES.findIndex((b) => b.id === activeId);
            const next = EXPLORE_MINDMAP_BRANCHES[(idx + 1) % EXPLORE_MINDMAP_BRANCHES.length]!;
            handleTriggerLightPath(next.id);
          }}
        >
          <Zap className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
          Step Next Light Path
        </button>
      </div>

      {/* Desktop / Tablet SVG + 3-Column Mind Map Canvas */}
      <div
        style={{
          position: "relative",
          borderRadius: "16px",
          border: "1px solid var(--border)",
          background:
            "radial-gradient(circle at 20% 50%, rgba(45, 212, 191, 0.08), transparent 45%), radial-gradient(circle at 85% 50%, rgba(56, 189, 248, 0.09), transparent 45%), rgba(8, 15, 26, 0.55)",
          padding: "16px",
          overflow: "hidden",
        }}
      >
        {/* SVG Animated Glowing Paths Layer (visible behind cards) */}
        <svg
          viewBox="0 0 1000 582"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="hidden md:block"
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
            zIndex: 0,
          }}
        >
          <defs>
            <filter id="sc-photon-glow" x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="4.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {EXPLORE_MINDMAP_BRANCHES.map((branch, idx) => {
            const nodeY = BRANCH_Y_COORDS[idx] ?? 290;
            const nodeLeftX = 290;
            const nodeRightX = 630;
            const hubToNodePath = `M ${HUB_POINT.x},${HUB_POINT.y} C ${HUB_POINT.x + 85},${HUB_POINT.y} ${nodeLeftX - 85},${nodeY} ${nodeLeftX},${nodeY}`;
            const nodeToGoalPath = `M ${nodeRightX},${nodeY} C ${nodeRightX + 105},${nodeY} ${GOAL_POINT.x - 105},${GOAL_POINT.y} ${GOAL_POINT.x},${GOAL_POINT.y}`;
            const fullPath = `${hubToNodePath} L ${nodeRightX},${nodeY} ${nodeToGoalPath.replace(/^M\s+[^\s]+/, "")}`;
            const isActive = branch.id === activeId;

            return (
              <g key={branch.id}>
                {/* Passive wire */}
                <path
                  d={hubToNodePath}
                  fill="none"
                  stroke={isActive ? branch.accent : "rgba(148, 163, 184, 0.22)"}
                  strokeOpacity={isActive ? 0.5 : 1}
                  strokeWidth={isActive ? 3 : 1.5}
                />
                <path
                  d={nodeToGoalPath}
                  fill="none"
                  stroke={isActive ? branch.accent : "rgba(148, 163, 184, 0.22)"}
                  strokeOpacity={isActive ? 0.55 : 1}
                  strokeWidth={isActive ? 3.2 : 1.5}
                />

                {/* Active Glowing Light Pulse + Traveling Light Orb */}
                {isActive && (
                  <>
                    <path
                      key={`glow-in-${branch.id}-${pulseCount}`}
                      d={hubToNodePath}
                      fill="none"
                      stroke={branch.accent}
                      strokeWidth="4.5"
                      strokeLinecap="round"
                      filter="url(#sc-photon-glow)"
                      className="sc-light-beam"
                    />
                    <path
                      key={`glow-out-${branch.id}-${pulseCount}`}
                      d={nodeToGoalPath}
                      fill="none"
                      stroke={branch.accent}
                      strokeWidth="5"
                      strokeLinecap="round"
                      filter="url(#sc-photon-glow)"
                      className="sc-light-beam"
                    />
                    <circle
                      key={`orb-${branch.id}-${pulseCount}`}
                      cx="-20"
                      cy="-20"
                      r="7"
                      fill="#ffffff"
                      stroke={branch.accent}
                      strokeWidth="3"
                      filter="url(#sc-photon-glow)"
                    >
                      <animateMotion dur="1.45s" repeatCount="indefinite" path={fullPath} />
                    </circle>
                  </>
                )}
              </g>
            );
          })}
        </svg>

        {/* Responsive 3-Column Mind Map Foreground */}
        <div
          style={{
            position: "relative",
            zIndex: 1,
            display: "grid",
            gridTemplateColumns: "minmax(160px, 0.72fr) minmax(280px, 1.35fr) minmax(250px, 1fr)",
            gap: "16px",
            alignItems: "center",
          }}
          className="max-md:!grid-cols-1"
        >
          {/* Column 1: Central Campus Book Hub */}
          <div className="flex flex-col items-center justify-center">
            <div
              className="card stack items-center text-center"
              style={{
                padding: "16px",
                gap: "6px",
                borderColor: activeBranch.accent,
                boxShadow: `0 0 26px ${activeBranch.glowRgba}`,
                maxWidth: "220px",
                width: "100%",
              }}
            >
              <span className="badge badge--ok" style={{ fontSize: "0.68rem" }}>
                CORE HUB
              </span>
              <strong style={{ fontSize: "1.05rem" }}>Campus Book</strong>
              <span className="muted" style={{ fontSize: "0.78rem" }}>
                6 integrated workflows powered by real permissions &amp; live schedules.
              </span>
            </div>
          </div>

          {/* Column 2: 6 Feature Mind Map Nodes + "What if user presses this button?" */}
          <div className="stack" style={{ gap: "10px" }}>
            {EXPLORE_MINDMAP_BRANCHES.map((branch) => {
              const isActive = branch.id === activeId;
              return (
                <div
                  key={branch.id}
                  data-branch-id={branch.id}
                  className="list-item"
                  style={{
                    padding: "10px 12px",
                    borderTopColor: isActive ? branch.accent : "var(--border)",
                    borderRightColor: isActive ? branch.accent : "var(--border)",
                    borderBottomColor: isActive ? branch.accent : "var(--border)",
                    borderLeftWidth: "4px",
                    borderLeftStyle: "solid",
                    borderLeftColor: branch.accent,
                    background: isActive ? "rgba(15, 23, 42, 0.88)" : "rgba(15, 23, 42, 0.58)",
                    boxShadow: isActive ? `0 0 22px ${branch.glowRgba}` : undefined,
                    transition:
                      "border-color 200ms ease, box-shadow 200ms ease, transform 200ms ease",
                    transform: isActive ? "translateX(3px)" : undefined,
                  }}
                >
                  <div
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "10px",
                      flexWrap: "wrap",
                    }}
                  >
                    <div className="row" style={{ alignItems: "center", gap: "8px", minWidth: 0 }}>
                      <span style={{ color: branch.accent }}>{renderBranchIcon(branch.id)}</span>
                      <div style={{ minWidth: 0 }}>
                        <strong style={{ fontSize: "0.9rem" }}>{branch.title}</strong>
                        <div className="muted" style={{ fontSize: "0.75rem", lineHeight: 1.35 }}>
                          {branch.summary}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleTriggerLightPath(branch.id)}
                      className={`btn ${isActive ? "sc-btn-primary" : "btn--secondary"} !min-h-8 !px-3 !py-1 text-xs shrink-0`}
                      style={isActive ? { boxShadow: `0 0 14px ${branch.glowRgba}` } : undefined}
                    >
                      What if user presses this button?
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Column 3: Illuminated Next Redirecting Goal */}
          <div className="flex flex-col justify-center">
            <div
              key={`${activeBranch.id}-${pulseCount}`}
              role="region"
              aria-live="polite"
              aria-label="Next Redirecting Goal"
              className="card stack sc-goal-illuminated"
              style={{
                padding: "16px",
                gap: "10px",
                borderColor: activeBranch.accent,
                background: "rgba(10, 20, 34, 0.92)",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <span
                  className="badge badge--ok"
                  style={{
                    fontSize: "0.68rem",
                    borderColor: activeBranch.accent,
                    color: activeBranch.accent,
                  }}
                >
                  NEXT REDIRECTING GOAL
                </span>
                <span className="badge" style={{ fontSize: "0.7rem" }}>
                  {activeBranch.goalRoute}
                </span>
              </div>

              <div className="stack" style={{ gap: "4px" }}>
                <span className="muted" style={{ fontSize: "0.72rem" }}>
                  Button simulated: <strong>{activeBranch.buttonPrompt}</strong>
                </span>
                <h3 style={{ margin: 0, fontSize: "1.05rem", color: "#f8fafc" }}>
                  {activeBranch.goalTitle}
                </h3>
                <p className="muted" style={{ margin: 0, fontSize: "0.82rem", lineHeight: 1.45 }}>
                  {activeBranch.goalDescription}
                </p>
              </div>

              <div
                className="stack"
                style={{
                  gap: "5px",
                  padding: "10px",
                  borderRadius: "10px",
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.1)",
                }}
              >
                <span
                  className="muted"
                  style={{ fontSize: "0.68rem", fontWeight: 700, textTransform: "uppercase" }}
                >
                  Path Trace
                </span>
                {activeBranch.steps.map((step, i) => (
                  <div key={step} style={{ fontSize: "0.78rem", color: "#e2e8f0" }}>
                    <span style={{ color: activeBranch.accent, fontWeight: 700 }}>{i + 1}. </span>
                    {step}
                  </div>
                ))}
              </div>

              <div
                className="row"
                style={{ alignItems: "center", gap: "6px", fontSize: "0.75rem" }}
              >
                <ShieldCheck className="h-3.5 w-3.5 text-teal-400 shrink-0" aria-hidden="true" />
                <span className="muted">{activeBranch.permissions}</span>
              </div>

              <Link
                href={targetHref}
                className="btn sc-btn-primary justify-center w-full"
                style={{ marginTop: "2px" }}
              >
                {signedIn ? `Open ${activeBranch.goalRoute}` : "Sign In to Reach This Goal"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
