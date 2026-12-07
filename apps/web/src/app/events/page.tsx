"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AuthenticatedUser } from "@smartcampus/contracts";
import { fetchCurrentUser, fetchEvents, getProfileOverride } from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";

interface StructuredEvent {
  readonly id: string;
  readonly eventName: string;
  readonly department: string;
  readonly semester: string;
  readonly batchYear: string;
  readonly eventDate: string;
  readonly eventTime: string;
  readonly requirements: string;
  readonly createdByRole: string;
}

const DEPT_COLORS: Record<string, { bg: string; border: string; badge: string }> = {
  AIML: { bg: "rgba(20, 184, 166, 0.12)", border: "rgba(94, 234, 212, 0.35)", badge: "#2dd4bf" },
  DSA: { bg: "rgba(56, 189, 248, 0.12)", border: "rgba(125, 211, 252, 0.35)", badge: "#38bdf8" },
  CSE: { bg: "rgba(129, 140, 248, 0.12)", border: "rgba(165, 180, 252, 0.35)", badge: "#818cf8" },
  ECE: { bg: "rgba(192, 132, 252, 0.12)", border: "rgba(216, 180, 254, 0.35)", badge: "#c084fc" },
  "All Departments": {
    bg: "rgba(251, 191, 36, 0.12)",
    border: "rgba(253, 224, 71, 0.35)",
    badge: "#fbbf24",
  },
};

function getDeptStyle(dept: string) {
  return (
    DEPT_COLORS[dept] ?? {
      bg: "rgba(52, 211, 153, 0.12)",
      border: "rgba(110, 231, 183, 0.35)",
      badge: "#34d399",
    }
  );
}

const STORAGE_KEY = "sc_preview_events_v2";

const SEED_EVENTS: StructuredEvent[] = [
  {
    id: "ev-1",
    eventName: "AIML Department Technical Symposium",
    department: "AIML",
    semester: "All Semesters / Entire Department",
    batchYear: "2026",
    eventDate: "2026-12-10",
    eventTime: "09:30",
    requirements: "College ID Card, Laptop, Notebook",
    createdByRole: "hod",
  },
  {
    id: "ev-2",
    eventName: "Machine Learning Lab Viva",
    department: "AIML",
    semester: "Sem 3",
    batchYear: "2026",
    eventDate: "2026-12-08",
    eventTime: "14:00",
    requirements: "Lab Record, Laptop, Pen",
    createdByRole: "teacher",
  },
  {
    id: "ev-3",
    eventName: "SmartCampus Winter Hackathon",
    department: "All Departments",
    semester: "All Semesters / Entire Department",
    batchYear: "All Years",
    eventDate: "2026-12-14",
    eventTime: "10:00",
    requirements: "Laptop, Charger, Student ID Card",
    createdByRole: "cr",
  },
];

function loadLocalEvents(): StructuredEvent[] {
  if (typeof window === "undefined") return SEED_EVENTS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as StructuredEvent[];
      if (Array.isArray(parsed)) return parsed;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_EVENTS));
  } catch {
    // Ignore storage errors
  }
  return SEED_EVENTS;
}

function saveLocalEvents(list: StructuredEvent[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export default function EventsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [events, setEvents] = useState<StructuredEvent[]>(SEED_EVENTS);
  const [loading, setLoading] = useState(true);
  const [deptFilter, setDeptFilter] = useState("all");
  const [yearFilter, setYearFilter] = useState("all");
  const [notice, setNotice] = useState<string | null>(null);

  const [eventName, setEventName] = useState("");
  const [department, setDepartment] = useState("AIML");
  const [semester, setSemester] = useState("All Semesters / Entire Department");
  const [batchYear, setBatchYear] = useState("2026");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("09:30");
  const [requirements, setRequirements] = useState("");

  useEffect(() => {
    let active = true;
    async function init() {
      const me = await fetchCurrentUser();
      if (!active) return;
      const u = me.ok ? me.data.user : null;
      setUser(u);
      if (u) {
        const ov = getProfileOverride(u.id);
        if (ov?.department) setDepartment(ov.department);
        if (ov?.batchYear) setBatchYear(ov.batchYear);
      }

      const local = loadLocalEvents();
      const apiRes = await fetchEvents({ limit: 50 });
      if (!active) return;
      if (apiRes.ok && apiRes.data.events.length > 0) {
        const mapped: StructuredEvent[] = apiRes.data.events.map((ev) => {
          const dt = new Date(ev.startsAt);
          return {
            id: ev.id,
            eventName: ev.title,
            department: ev.branchId || "All Departments",
            semester: ev.semesterId ?? "All Semesters / Entire Department",
            batchYear: "2026",
            eventDate: dt.toISOString().slice(0, 10),
            eventTime: dt.toISOString().slice(11, 16),
            requirements: ev.description ?? ev.location ?? "College ID Card",
            createdByRole: "hod",
          };
        });
        setEvents([...mapped, ...local]);
      } else {
        setEvents(local);
      }
      setLoading(false);
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return <LoadingScreen message="Loading campus events..." />;
  }

  const canManage = user?.role === "hod" || user?.role === "teacher" || user?.role === "cr";

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !eventName.trim() || !eventDate) return;
    const created: StructuredEvent = {
      id: `ev-${Date.now()}`,
      eventName: eventName.trim(),
      department: department.trim() || "All Departments",
      semester: semester.trim() || "All Semesters / Entire Department",
      batchYear: batchYear || "2026",
      eventDate,
      eventTime: eventTime || "09:00",
      requirements: requirements.trim() || "College ID Card",
      createdByRole: user?.role ?? "hod",
    };
    const next = [created, ...events];
    setEvents(next);
    saveLocalEvents(next);
    setEventName("");
    setRequirements("");
    setNotice(
      `Event "${created.eventName}" added for ${created.department} (${created.batchYear} · ${created.semester}).`,
    );
  }

  function handleDelete(id: string) {
    if (!canManage) return;
    const next = events.filter((ev) => ev.id !== id);
    setEvents(next);
    saveLocalEvents(next);
    setNotice("Event deleted.");
  }

  const departments = Array.from(new Set(events.map((e) => e.department)));
  const visibleEvents = events.filter((ev) => {
    if (deptFilter !== "all" && ev.department !== deptFilter) return false;
    if (yearFilter !== "all" && ev.batchYear !== "All Years" && ev.batchYear !== yearFilter) {
      return false;
    }
    return true;
  });

  return (
    <div className="stack">
      <section className="card stack sc-enter">
        <div
          className="row"
          style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
        >
          <div>
            <h1 className="card__title" style={{ margin: 0 }}>
              Campus Events &amp; Requirements
            </h1>
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
              {canManage
                ? "Post colorful department-wide or batch/semester-specific events with required items."
                : "View upcoming events for your department and batch year. (Only HOD, Teacher, and CR can add or delete events.)"}
            </p>
          </div>
          <div className="row" style={{ gap: "0.5rem" }}>
            <select
              className="input sc-input"
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="all">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              className="input sc-input"
              aria-label="Filter by batch year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value="all">All Years</option>
              {["2024", "2025", "2026", "2027", "2028"].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
        {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
      </section>

      {canManage && (
        <section className="card stack sc-enter">
          <h2 className="card__title" style={{ margin: 0 }}>
            Add Event ({user?.role.toUpperCase()})
          </h2>
          <form className="stack" onSubmit={handleCreate}>
            <div className="grid-2">
              <label className="sc-field">
                <span className="sc-field__label">Event Name</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. AIML Technical Symposium"
                  value={eventName}
                  onChange={(e) => setEventName(e.target.value)}
                  required
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Department</span>
                <select
                  className="input sc-input"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                >
                  <option value="AIML">AIML</option>
                  <option value="DSA">DSA</option>
                  <option value="CSE">CSE</option>
                  <option value="ECE">ECE</option>
                  <option value="EEE">EEE</option>
                  <option value="MECH">MECH</option>
                  <option value="CIVIL">CIVIL</option>
                  <option value="All Departments">All Departments</option>
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Target Year / Semester</span>
                <select
                  className="input sc-input"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                >
                  {[
                    "All Semesters / Entire Department",
                    "1st Year",
                    "2nd Year",
                    "3rd Year",
                    "4th Year",
                    "Sem 1",
                    "Sem 2",
                    "Sem 3",
                    "Sem 4",
                    "Sem 5",
                    "Sem 6",
                    "Sem 7",
                    "Sem 8",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Academic Batch Year</span>
                <select
                  className="input sc-input"
                  value={batchYear}
                  onChange={(e) => setBatchYear(e.target.value)}
                >
                  {["2026", "2025", "2024", "2027", "2028", "All Years"].map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Event Date</span>
                <input
                  type="date"
                  className="input sc-input"
                  value={eventDate}
                  onChange={(e) => setEventDate(e.target.value)}
                  required
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Event Time</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  required
                />
              </label>
            </div>
            <label className="sc-field">
              <span className="sc-field__label">What Students Must Bring / Requirements</span>
              <input
                type="text"
                className="input sc-input"
                placeholder="e.g. College ID Card, Laptop, Lab Record, Scientific Calculator"
                value={requirements}
                onChange={(e) => setRequirements(e.target.value)}
              />
            </label>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn sc-btn-primary">
                + Add Event
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="stack">
        {visibleEvents.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0, textAlign: "center" }}>
              No events match this department/year filter.
            </p>
          </div>
        ) : (
          visibleEvents.map((ev) => {
            const st = getDeptStyle(ev.department);
            return (
              <div
                key={ev.id}
                className="card stack sc-hover-lift"
                style={{
                  background: st.bg,
                  borderColor: st.border,
                  borderLeft: `4px solid ${st.badge}`,
                }}
              >
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "0.5rem",
                  }}
                >
                  <div
                    className="row"
                    style={{ alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}
                  >
                    <strong style={{ fontSize: "1.05rem" }}>{ev.eventName}</strong>
                    <span
                      className="badge"
                      style={{
                        background: st.bg,
                        border: `1px solid ${st.border}`,
                        color: st.badge,
                      }}
                    >
                      {ev.department}
                    </span>
                    <span className="badge badge--ok">{ev.batchYear}</span>
                    <span className="badge badge--pending">{ev.semester}</span>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      style={{ padding: "0.3rem 0.65rem", fontSize: "0.78rem" }}
                      onClick={() => handleDelete(ev.id)}
                    >
                      Delete
                    </button>
                  )}
                </div>
                <div
                  className="row"
                  style={{ gap: "1.5rem", flexWrap: "wrap", fontSize: "0.88rem" }}
                >
                  <span>
                    <strong>Date:</strong> {ev.eventDate}
                  </span>
                  <span>
                    <strong>Time:</strong> {ev.eventTime}
                  </span>
                  <span>
                    <strong>What Students Must Bring:</strong>{" "}
                    <span className="muted">{ev.requirements}</span>
                  </span>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
