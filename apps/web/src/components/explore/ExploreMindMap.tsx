"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { PublicLegalFooter } from "../PublicLegalFooter";

export interface MindMapBranch {
  readonly id: string;
  readonly title: string;
  readonly beginnerHint: string;
  readonly summary: string;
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
    id: "classes",
    title: "1. Classes & Chat",
    beginnerHint: "Join your class with a code or QR",
    summary: "Keep all classmates, teachers, CR updates, and class discussions in one place.",
    goalTitle: "Inside Your Class Hub",
    goalRoute: "/classes",
    goalDescription:
      "You land in your joined class workspace with live chat, class schedule, notes, events, and assignments.",
    steps: [
      "Enter class invite code or scan QR",
      "Join automatically with your verified account",
      "Start chatting & viewing class resources",
    ],
    permissions: "Teachers · CRs · Enrolled Students",
    accent: "#2dd4bf",
    glowRgba: "rgba(45, 212, 191, 0.48)",
  },
  {
    id: "schedule",
    title: "2. My Schedule",
    beginnerHint: "See what class is right now or up next",
    summary:
      "Scan a timetable photo or combine your joined classes cleanly without overlapping times.",
    goalTitle: "Conflict-Free Weekly Schedule + Home Sync",
    goalRoute: "/schedule",
    goalDescription:
      "Your personal Monday–Saturday grid saves cleanly and puts your next upcoming class right on your Home screen.",
    steps: [
      "Pick classes or upload a timetable photo",
      "Auto Arrange resolves batch clashes",
      "Your next class appears right on Home",
    ],
    permissions: "All Users (Teachers see subjects they teach)",
    accent: "#38bdf8",
    glowRgba: "rgba(56, 189, 248, 0.48)",
  },
  {
    id: "notes",
    title: "3. Notes Mind Map",
    beginnerHint: "Find notes by subject, never lost in chats",
    summary:
      "Study files are grouped visually by Subject and Module so you can read or download fast.",
    goalTitle: "Visual Subject Tree & Instant Reader",
    goalRoute: "/notes",
    goalDescription:
      "Click any subject branch to expand stacked notes with page-turn controls, quick preview, and download.",
    steps: [
      "Select a subject branch in the Mind Map",
      "Browse stacked pages with << and >>",
      "Open files inline or download anytime",
    ],
    permissions: "Read: Class Members · Upload: Teacher / CR",
    accent: "#a78bfa",
    glowRgba: "rgba(167, 139, 250, 0.48)",
  },
  {
    id: "assignments",
    title: "4. Assignments & Files",
    beginnerHint: "Track deadlines and submit work",
    summary:
      "Teachers can attach task files or draft assignments with AI; students submit right inside.",
    goalTitle: "Assignments Desk & Progress",
    goalRoute: "/classes",
    goalDescription:
      "Teachers post tasks with private attachments and see completion counts; students open files and upload answers.",
    steps: [
      "Teacher drafts or attaches an assignment",
      "Classmates get an instant reminder alert",
      "Submit work cleanly before the deadline",
    ],
    permissions: "Create: Teacher / CR · Submit: Students",
    accent: "#fb923c",
    glowRgba: "rgba(251, 146, 60, 0.48)",
  },
  {
    id: "ai",
    title: "5. CampusArc AI",
    beginnerHint: "Ask questions or get help within rules",
    summary:
      "Ask about classes or let Teachers & CRs ask AI to draft an assignment or create a class event.",
    goalTitle: "Role-Safe AI Assistant",
    goalRoute: "/classes",
    goalDescription:
      "Students get study help & class answers; Teachers and CRs can ask AI to create events for classes they lead.",
    steps: [
      "Open the AI button from anywhere",
      "Type a plain question or class request",
      "AI checks your role and runs safely",
    ],
    permissions: "Study Help: All · Class Actions: Teacher / CR",
    accent: "#34d399",
    glowRgba: "rgba(52, 211, 153, 0.48)",
  },
  {
    id: "alerts",
    title: "6. Instant Alerts",
    beginnerHint: "Never miss exams, events, or changes",
    summary: "Real-time notifications take you straight to the exact class or exam notice.",
    goalTitle: "One-Click Deep Jump",
    goalRoute: "/notifications",
    goalDescription:
      "Clicking any alert automatically marks it read and opens the exact class event or assignment.",
    steps: [
      "Click the Bell icon in the top bar",
      "Scroll all class reminders & events",
      "Tap an alert to mark read and open it",
    ],
    permissions: "Scoped strictly to your classes",
    accent: "#f472b6",
    glowRgba: "rgba(244, 114, 182, 0.48)",
  },
];

function renderBranchIcon(id: string) {
  const cls = "h-4 w-4 shrink-0";
  switch (id) {
    case "classes":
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

type JourneyPhase = "idle" | "at_feature" | "at_goal";
type MovingSegment = "hub_to_feature" | "feature_to_goal" | null;

const HUB_POINT = { x: 145, y: 240 };
const FEATURE_LEFT_X = 305;
const FEATURE_RIGHT_X = 635;
const GOAL_POINT = { x: 815, y: 240 };
const BRANCH_Y_COORDS = [44, 122, 200, 278, 356, 434] as const;

export function ExploreMindMap({ signedIn }: { readonly signedIn: boolean }) {
  const [phase, setPhase] = useState<JourneyPhase>("idle");
  const [activeId, setActiveId] = useState<string>(EXPLORE_MINDMAP_BRANCHES[0]!.id);
  const [movingSegment, setMovingSegment] = useState<MovingSegment>(null);
  const [orbPos, setOrbPos] = useState<{ x: number; y: number }>(HUB_POINT);
  const [drawnProgress, setDrawnProgress] = useState(1);

  const pathRefs = useRef<Record<string, SVGPathElement | null>>({});
  const animFrameRef = useRef<number | null>(null);

  const activeIndex = Math.max(
    0,
    EXPLORE_MINDMAP_BRANCHES.findIndex((b) => b.id === activeId),
  );
  const activeBranch = EXPLORE_MINDMAP_BRANCHES[activeIndex] ?? EXPLORE_MINDMAP_BRANCHES[0]!;

  function runSingleShotLight(
    pathKey: string,
    segment: Exclude<MovingSegment, null>,
    endFallback: { x: number; y: number },
  ) {
    if (animFrameRef.current !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const pathEl = pathRefs.current[pathKey];
    const hasGeometry =
      !reduced &&
      pathEl &&
      typeof pathEl.getTotalLength === "function" &&
      typeof pathEl.getPointAtLength === "function" &&
      typeof requestAnimationFrame === "function";

    if (!hasGeometry) {
      setMovingSegment(null);
      setDrawnProgress(1);
      setOrbPos(endFallback);
      return;
    }

    const totalLen = Math.max(1, pathEl.getTotalLength());
    const startPt = pathEl.getPointAtLength(0);
    setMovingSegment(segment);
    setDrawnProgress(0);
    setOrbPos({ x: startPt.x, y: startPt.y });

    const durationMs = 680;
    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const rawT = Math.min(1, elapsed / durationMs);
      // Ease-out cubic so light slows cleanly as it docks at the node
      const eased = 1 - Math.pow(1 - rawT, 3);
      const pt = pathEl.getPointAtLength(eased * totalLen);
      setOrbPos({ x: pt.x, y: pt.y });
      setDrawnProgress(eased);

      if (rawT < 1) {
        animFrameRef.current = requestAnimationFrame(tick);
      } else {
        animFrameRef.current = null;
        setMovingSegment(null);
        setDrawnProgress(1);
      }
    };

    animFrameRef.current = requestAnimationFrame(tick);
  }

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  function handleSelectStartHub() {
    const firstId = EXPLORE_MINDMAP_BRANCHES[0]!.id;
    const y0 = BRANCH_Y_COORDS[0] ?? 44;
    setActiveId(firstId);
    setPhase("at_feature");
    runSingleShotLight(`in-${firstId}`, "hub_to_feature", { x: FEATURE_LEFT_X, y: y0 });
  }

  function handleSelectFeatureNode(branchId: string, idx: number) {
    const targetY = BRANCH_Y_COORDS[idx] ?? 240;
    setActiveId(branchId);
    setPhase("at_feature");
    runSingleShotLight(`in-${branchId}`, "hub_to_feature", { x: FEATURE_LEFT_X, y: targetY });
  }

  function handleContinueToGoal() {
    if (phase === "idle") {
      handleSelectStartHub();
      return;
    }
    setPhase("at_goal");
    runSingleShotLight(`out-${activeBranch.id}`, "feature_to_goal", GOAL_POINT);
  }

  const targetHref = signedIn
    ? activeBranch.goalRoute
    : `/signin?next=${encodeURIComponent(activeBranch.goalRoute)}`;

  const showInGlow = phase === "at_feature" || phase === "at_goal";
  const showOutGlow = phase === "at_goal";
  const pausedAtFeature = phase === "at_feature" && movingSegment === null;
  const arrivedAtGoal = phase === "at_goal" && movingSegment === null;

  return (
    <section
      className="card stack"
      style={{
        gap: "10px",
        padding: "14px 16px",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
      }}
      aria-label="CampusArc Beginner Mind Map"
    >
      {/* Compact Header Strip inside Diagram */}
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <div className="row" style={{ alignItems: "center", gap: "10px", minWidth: 0 }}>
          <img
            src="/images/campus-crest.png"
            alt="CampusArc logo"
            width={34}
            height={34}
            style={{ objectFit: "cover", borderRadius: "9px", flexShrink: 0 }}
          />
          <div>
            <h1 className="page-title" style={{ margin: 0, fontSize: "1.08rem", lineHeight: 1.2 }}>
              How CampusArc Works
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: "0.78rem" }}>
              {phase === "idle"
                ? "Step 1: Click Start or any feature node on the map to move the light."
                : pausedAtFeature
                  ? `Paused at "${activeBranch.title}" — click the Continuation node on the right to finish the path.`
                  : movingSegment !== null
                    ? "Moving light along the selected path…"
                    : `Arrived at destination for "${activeBranch.title}" — click another feature anytime.`}
            </p>
          </div>
        </div>

        <div className="row" style={{ gap: "8px" }}>
          {signedIn ? (
            <Link href="/" className="btn sc-btn-primary !min-h-8 !px-3 !py-1 text-xs">
              Home Dashboard
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <>
              <Link href="/signin" className="btn sc-btn-primary !min-h-8 !px-3.5 !py-1 text-xs">
                Sign In
              </Link>
              <Link
                href="/signin?mode=register"
                className="btn btn--secondary !min-h-8 !px-3 !py-1 text-xs"
              >
                Create Account
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Main Window-Fit Interactive Diagram Canvas */}
      <div
        className="sc-explore-canvas"
        style={{
          position: "relative",
          flex: 1,
          borderRadius: "14px",
          padding: "12px 14px",
          overflow: "hidden",
          display: "flex",
          alignItems: "center",
        }}
      >
        {/* SVG Path Layer */}
        <svg
          viewBox="0 0 960 478"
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
            <filter id="sc-photon-glow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {EXPLORE_MINDMAP_BRANCHES.map((branch, idx) => {
            const nodeY = BRANCH_Y_COORDS[idx] ?? 240;
            const inD = `M ${HUB_POINT.x},${HUB_POINT.y} C ${HUB_POINT.x + 80},${HUB_POINT.y} ${FEATURE_LEFT_X - 80},${nodeY} ${FEATURE_LEFT_X},${nodeY}`;
            const outD = `M ${FEATURE_RIGHT_X},${nodeY} C ${FEATURE_RIGHT_X + 90},${nodeY} ${GOAL_POINT.x - 90},${GOAL_POINT.y} ${GOAL_POINT.x},${GOAL_POINT.y}`;
            const isSelected = branch.id === activeId;
            const isLitIn = isSelected && showInGlow;
            const isLitOut = isSelected && showOutGlow;

            return (
              <g key={branch.id}>
                {/* Base quiet guide lines */}
                <path
                  ref={(el) => {
                    pathRefs.current[`in-${branch.id}`] = el;
                  }}
                  d={inD}
                  fill="none"
                  stroke="rgba(148, 163, 184, 0.22)"
                  strokeWidth="1.5"
                  strokeDasharray="4 4"
                />
                <path
                  ref={(el) => {
                    pathRefs.current[`out-${branch.id}`] = el;
                  }}
                  d={outD}
                  fill="none"
                  stroke={isLitIn && !isLitOut ? branch.accent : "rgba(148, 163, 184, 0.2)"}
                  strokeOpacity={isLitIn && !isLitOut ? 0.32 : 1}
                  strokeWidth={isLitIn && !isLitOut ? 2 : 1.5}
                  strokeDasharray="4 4"
                />

                {/* Illuminated path segments (only after user clicks node -> paused cleanly) */}
                {isLitIn && (
                  <path
                    d={inD}
                    fill="none"
                    stroke={branch.accent}
                    strokeWidth="3.8"
                    strokeLinecap="round"
                    filter="url(#sc-photon-glow)"
                    pathLength={100}
                    strokeDasharray="100"
                    strokeDashoffset={
                      movingSegment === "hub_to_feature"
                        ? Math.max(0, 100 - drawnProgress * 100)
                        : 0
                    }
                  />
                )}
                {isLitOut && (
                  <path
                    d={outD}
                    fill="none"
                    stroke={branch.accent}
                    strokeWidth="4"
                    strokeLinecap="round"
                    filter="url(#sc-photon-glow)"
                    pathLength={100}
                    strokeDasharray="100"
                    strokeDashoffset={
                      movingSegment === "feature_to_goal"
                        ? Math.max(0, 100 - drawnProgress * 100)
                        : 0
                    }
                  />
                )}
              </g>
            );
          })}

          {/* Single Light Orb: rests at Start (idle), travels on click, pauses at destination node */}
          <circle
            cx={
              phase === "idle"
                ? HUB_POINT.x
                : movingSegment !== null
                  ? orbPos.x
                  : phase === "at_feature"
                    ? FEATURE_RIGHT_X
                    : GOAL_POINT.x
            }
            cy={
              phase === "idle"
                ? HUB_POINT.y
                : movingSegment !== null
                  ? orbPos.y
                  : phase === "at_feature"
                    ? (BRANCH_Y_COORDS[activeIndex] ?? 240)
                    : GOAL_POINT.y
            }
            r={movingSegment !== null ? 7 : 6}
            fill="#ffffff"
            stroke={phase === "idle" ? "#2dd4bf" : activeBranch.accent}
            strokeWidth="3"
            filter="url(#sc-photon-glow)"
          />
        </svg>

        {/* Responsive 3-Column Interactive Grid */}
        <div
          style={{
            position: "relative",
            zIndex: 1,
            width: "100%",
            display: "grid",
            gridTemplateColumns:
              "minmax(150px, 0.65fr) minmax(270px, 1.35fr) minmax(240px, 0.95fr)",
            gap: "14px",
            alignItems: "center",
          }}
          className="max-md:!grid-cols-1"
        >
          {/* Column 1: Start Hub */}
          <div className="flex flex-col items-center justify-center">
            <button
              type="button"
              onClick={handleSelectStartHub}
              className="card stack items-center text-center cursor-pointer w-full"
              style={{
                padding: "18px 16px",
                gap: "6px",
                maxWidth: "206px",
                minHeight: "130px",
                height: "auto",
                justifyContent: "center",
                overflow: "visible",
                borderColor: phase === "idle" ? "#2dd4bf" : activeBranch.accent,
                boxShadow:
                  phase === "idle"
                    ? "0 0 22px rgba(45, 212, 191, 0.32)"
                    : `0 0 18px ${activeBranch.glowRgba}`,
              }}
            >
              <span className="badge badge--ok" style={{ fontSize: "0.66rem" }}>
                START HERE
              </span>
              <strong style={{ fontSize: "0.98rem", lineHeight: 1.25 }}>CampusArc</strong>
              <span className="muted" style={{ fontSize: "0.74rem", lineHeight: 1.4 }}>
                Click to start, or pick any&nbsp;
                <span className="whitespace-nowrap">topic&nbsp;→</span>
              </span>
            </button>
          </div>

          {/* Column 2: 6 Beginner-Friendly Feature Nodes (Click Node -> Light Moves & Pauses) */}
          <div className="stack" style={{ gap: "7px" }}>
            {EXPLORE_MINDMAP_BRANCHES.map((branch, idx) => {
              const isSelected = phase !== "idle" && branch.id === activeId;
              return (
                <button
                  key={branch.id}
                  type="button"
                  data-branch-id={branch.id}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectFeatureNode(branch.id, idx)}
                  className={`list-item text-left w-full cursor-pointer sc-explore-node ${isSelected ? "is-selected" : ""}`}
                  style={{
                    padding: "8px 11px",
                    borderTopWidth: "1px",
                    borderRightWidth: "1px",
                    borderBottomWidth: "1px",
                    borderTopStyle: "solid",
                    borderRightStyle: "solid",
                    borderBottomStyle: "solid",
                    borderTopColor: isSelected ? branch.accent : "var(--border)",
                    borderRightColor: isSelected ? branch.accent : "var(--border)",
                    borderBottomColor: isSelected ? branch.accent : "var(--border)",
                    borderLeftWidth: "4px",
                    borderLeftStyle: "solid",
                    borderLeftColor: branch.accent,
                    boxShadow: isSelected ? `0 0 18px ${branch.glowRgba}` : undefined,
                    transition:
                      "border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease",
                    transform: isSelected ? "translateX(3px)" : undefined,
                  }}
                >
                  <div
                    className="row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <div className="row" style={{ alignItems: "center", gap: "8px", minWidth: 0 }}>
                      <span style={{ color: branch.accent }}>{renderBranchIcon(branch.id)}</span>
                      <div style={{ minWidth: 0 }}>
                        <strong className="sc-explore-title" style={{ fontSize: "0.86rem", display: "block" }}>
                          {branch.title}
                        </strong>
                        <span
                          className="sc-explore-desc"
                          style={{
                            fontSize: "0.73rem",
                            display: "block",
                            lineHeight: 1.25,
                          }}
                        >
                          {branch.beginnerHint}
                        </span>
                      </div>
                    </div>
                    {isSelected && (
                      <span
                        className="badge badge--ok shrink-0"
                        style={{
                          fontSize: "0.65rem",
                          borderColor: branch.accent,
                          color: branch.accent,
                        }}
                      >
                        {phase === "at_feature" ? "Paused here" : "Connected"}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Column 3: Continuation Node -> Destination Goal */}
          <div className="flex flex-col justify-center">
            <div
              role="region"
              aria-live="polite"
              aria-label="Destination Goal"
              className={`card stack sc-explore-goal ${arrivedAtGoal ? "sc-goal-illuminated" : ""}`}
              style={{
                padding: "13px 14px",
                gap: "8px",
                borderColor:
                  phase === "at_goal"
                    ? activeBranch.accent
                    : phase === "at_feature"
                      ? activeBranch.accent
                      : "var(--border)",
              }}
            >
              {phase === "idle" ? (
                <>
                  <span className="badge" style={{ width: "fit-content", fontSize: "0.66rem" }}>
                    STEP-BY-STEP GUIDE
                  </span>
                  <h2 className="sc-explore-title" style={{ margin: 0, fontSize: "0.98rem" }}>
                    Choose Any Feature Node
                  </h2>
                  <p className="sc-explore-desc" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.4 }}>
                    Press any of the 6 topics in the middle column. The light beam will travel to
                    that topic and pause until you click to continue here.
                  </p>
                  <button
                    type="button"
                    className="btn sc-btn-primary !min-h-8 text-xs justify-center w-full"
                    onClick={handleSelectStartHub}
                  >
                    Start With Step 1
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : phase === "at_feature" ? (
                <>
                  <div
                    className="row"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <span
                      className="badge badge--ok"
                      style={{
                        fontSize: "0.66rem",
                        borderColor: activeBranch.accent,
                        color: activeBranch.accent,
                      }}
                    >
                      NEXT STEP (CLICK TO CONTINUE)
                    </span>
                  </div>
                  <h2 className="sc-explore-title" style={{ margin: 0, fontSize: "0.96rem" }}>
                    {activeBranch.title}
                  </h2>
                  <p className="sc-explore-desc" style={{ margin: 0, fontSize: "0.78rem", lineHeight: 1.4 }}>
                    {activeBranch.summary}
                  </p>
                  <div
                    className="sc-explore-pause-box"
                    style={{
                      padding: "8px 10px",
                      borderRadius: "8px",
                      border: `1px dashed ${activeBranch.accent}`,
                      fontSize: "0.75rem",
                    }}
                  >
                    Light is paused at <strong>{activeBranch.title}</strong>. Press below to send it
                    to the final destination:
                  </div>
                  <button
                    type="button"
                    className="btn sc-btn-primary !min-h-9 text-xs justify-center w-full"
                    style={{ boxShadow: `0 0 16px ${activeBranch.glowRgba}` }}
                    onClick={handleContinueToGoal}
                  >
                    Continue to Destination Goal
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </>
              ) : (
                <>
                  <div
                    className="row"
                    style={{ justifyContent: "space-between", alignItems: "center" }}
                  >
                    <span
                      className="badge badge--ok"
                      style={{
                        fontSize: "0.66rem",
                        borderColor: activeBranch.accent,
                        color: activeBranch.accent,
                      }}
                    >
                      <CheckCircle2 className="h-3 w-3 mr-1 inline" aria-hidden="true" />
                      GOAL REACHED
                    </span>
                    <span className="badge" style={{ fontSize: "0.68rem" }}>
                      {activeBranch.goalRoute}
                    </span>
                  </div>

                  <h2 className="sc-explore-title" style={{ margin: 0, fontSize: "0.98rem" }}>
                    {activeBranch.goalTitle}
                  </h2>
                  <p className="sc-explore-desc" style={{ margin: 0, fontSize: "0.77rem", lineHeight: 1.38 }}>
                    {activeBranch.goalDescription}
                  </p>

                  <div
                    className="stack"
                    style={{
                      gap: "4px",
                      padding: "8px 10px",
                      borderRadius: "9px",
                      background: "var(--surface-muted)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {activeBranch.steps.map((step, i) => (
                      <div key={step} style={{ fontSize: "0.74rem", color: "var(--text)" }}>
                        <span style={{ color: activeBranch.accent, fontWeight: 700 }}>
                          {i + 1}.{" "}
                        </span>
                        {step}
                      </div>
                    ))}
                  </div>

                  <div
                    className="row"
                    style={{ alignItems: "center", gap: "6px", fontSize: "0.72rem" }}
                  >
                    <ShieldCheck
                      className="h-3.5 w-3.5 text-teal-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="muted">{activeBranch.permissions}</span>
                  </div>

                  <Link
                    href={targetHref}
                    className="btn sc-btn-primary !min-h-9 text-xs justify-center w-full"
                  >
                    {signedIn ? `Open ${activeBranch.goalRoute}` : "Sign In"}
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      <PublicLegalFooter compact />
    </section>
  );
}
