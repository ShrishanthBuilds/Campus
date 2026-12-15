"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  BranchOption,
  EventDto,
  EventTypeDto,
} from "@smartcampus/contracts";
import {
  approveEvent,
  createEvent,
  deleteEvent,
  fetchAssociations,
  fetchCurrentUser,
  fetchEventHistory,
  fetchEvents,
  fetchOnboardingCatalog,
  updateEvent,
  type AssociationClassDto,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { DEMO_EVENTS } from "../../lib/demo-data";

const EVENT_TYPE_OPTIONS: readonly { value: EventTypeDto; label: string }[] = [
  { value: "academic", label: "Academic" },
  { value: "exam", label: "Exam" },
  { value: "hackathon", label: "Hackathon" },
  { value: "assignment", label: "Assignment" },
  { value: "holiday", label: "Holiday" },
  { value: "announcement", label: "Announcement" },
];

type EventTab = "upcoming" | "pending" | "history";

function formatEventStatus(ev: EventDto): { label: string; badgeClass: string } {
  if (ev.status === "cancelled") {
    return { label: "Cancelled", badgeClass: "badge--rejected" };
  }
  if (ev.isExpired || ev.status === "expired") {
    return { label: "Expired", badgeClass: "badge--rejected" };
  }
  if (ev.isPostponed) {
    return { label: "Postponed", badgeClass: "badge--pending" };
  }
  if (ev.status === "pending_approval") {
    return { label: "Pending Approval", badgeClass: "badge--pending" };
  }
  if (ev.status === "draft") {
    return { label: "Draft", badgeClass: "badge--pending" };
  }
  return { label: "Published", badgeClass: "badge--ok" };
}

function dedupeBranchesByName(branches: readonly BranchOption[]): BranchOption[] {
  const seen = new Set<string>();
  const out: BranchOption[] = [];
  for (const b of branches) {
    const key = b.name.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(b);
    }
  }
  return out;
}

export default function EventsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [events, setEvents] = useState<EventDto[]>([]);
  const [historyEvents, setHistoryEvents] = useState<EventDto[]>([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [classes, setClasses] = useState<AssociationClassDto[]>([]);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<EventTab>("upcoming");
  const [typeFilter, setTypeFilter] = useState<"all" | EventTypeDto>("all");
  const [deptNameFilter, setDeptNameFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [showCreateForm, setShowCreateForm] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    id: string;
    kind: "cancel" | "delete";
  } | null>(null);
  const [postponeTargetId, setPostponeTargetId] = useState<string | null>(null);
  const [postponeDate, setPostponeDate] = useState("");
  const [postponeTime, setPostponeTime] = useState("09:30");

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState<EventTypeDto>("academic");
  const [branchId, setBranchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [classId, setClassId] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("09:30");
  const [endTime, setEndTime] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  async function loadAll() {
    setError(null);
    const me = await fetchCurrentUser();
    const u = me.ok ? me.data.user : null;
    setUser(u);
    if (!u || u.id.startsWith("preview-")) {
      setLoading(false);
      return;
    }

    const canManageRole =
      u.role === "hod" || u.role === "teacher" || u.role === "cr" || u.role === "admin";

    const [evRes, catRes, assocRes] = await Promise.all([
      fetchEvents({ limit: 120, includeUnpublished: canManageRole }),
      fetchOnboardingCatalog(),
      canManageRole ? fetchAssociations() : Promise.resolve(null),
    ]);

    if (evRes.ok) {
      setEvents(evRes.data.events);
    } else {
      setError(evRes.error.message);
    }
    if (catRes.ok) {
      setCatalog(catRes.data);
      const preferredBranch = u.branchIds[0] ?? catRes.data.branches[0]?.id ?? "";
      setBranchId((prev) => prev || preferredBranch);
    }
    if (assocRes && assocRes.ok) {
      const flatClasses = assocRes.data.associations.flatMap((a) => a.classes);
      setClasses(flatClasses);
      if (u.role === "cr" && flatClasses[0]) {
        setClassId(flatClasses[0].id);
        if (flatClasses[0].branchId) setBranchId(flatClasses[0].branchId);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleTabChange(nextTab: EventTab) {
    setActiveTab(nextTab);
    if (nextTab === "history" && !historyLoaded) {
      const res = await fetchEventHistory();
      if (res.ok) {
        setHistoryEvents(res.data.events);
        setHistoryLoaded(true);
      } else {
        setError(res.error.message);
      }
    }
  }

  const branchById = useMemo(
    () => new Map((catalog?.branches ?? []).map((b) => [b.id, b])),
    [catalog],
  );
  const collegeById = useMemo(
    () => new Map((catalog?.colleges ?? []).map((c) => [c.id, c])),
    [catalog],
  );
  const classById = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);

  // Scope form branches to the user's college(s) for non-admins, or group by college for admins.
  const userCollegeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const bid of user?.branchIds ?? []) {
      const b = branchById.get(bid);
      if (b) ids.add(b.collegeId);
    }
    if (ids.size === 0) {
      for (const c of classes) {
        if (c.branchId) {
          const b = branchById.get(c.branchId);
          if (b) ids.add(b.collegeId);
        }
      }
    }
    return ids;
  }, [user, classes, branchById]);

  const formBranchGroups = useMemo(() => {
    const allBranches = catalog?.branches ?? [];
    const scoped =
      user && user.role !== "admin" && userCollegeIds.size > 0
        ? allBranches.filter((b) => userCollegeIds.has(b.collegeId))
        : allBranches;

    const groups = new Map<string, { collegeName: string; branches: BranchOption[] }>();
    for (const b of scoped) {
      const col = collegeById.get(b.collegeId);
      const groupKey = col?.id ?? b.collegeId;
      const existing = groups.get(groupKey) ?? {
        collegeName: col ? `${col.name} (${col.code})` : "Institution",
        branches: [],
      };
      if (
        !existing.branches.some(
          (item) => item.name.trim().toLowerCase() === b.name.trim().toLowerCase(),
        )
      ) {
        existing.branches.push(b);
      }
      groups.set(groupKey, existing);
    }
    return [...groups.entries()].map(([id, g]) => ({ id, ...g }));
  }, [catalog, user, userCollegeIds, collegeById]);

  // Deduplicated department names for the filter dropdown (never shows 13x duplicates).
  const filterDepartmentNames = useMemo(() => {
    const allBranches = catalog?.branches ?? [];
    const scoped =
      user && user.role !== "admin" && userCollegeIds.size > 0
        ? allBranches.filter((b) => userCollegeIds.has(b.collegeId))
        : allBranches;
    const names = new Set<string>();
    for (const b of dedupeBranchesByName(scoped)) {
      names.add(b.name);
    }
    for (const ev of events) {
      const bName = branchById.get(ev.branchId)?.name;
      if (bName) names.add(bName);
    }
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [catalog, events, user, userCollegeIds, branchById]);

  if (loading) {
    return <LoadingScreen message="Loading campus events..." />;
  }

  const canManage =
    user !== null &&
    (user.role === "hod" || user.role === "teacher" || user.role === "cr" || user.role === "admin");

  const isApprover = user !== null && (user.role === "hod" || user.role === "admin");

  function canEditEvent(ev: EventDto): boolean {
    if (!user || !canManage) return false;
    if (user.role === "admin" || user.role === "hod") return true;
    if (user.role === "teacher") return ev.createdById === user.id;
    if (user.role === "cr") return Boolean(ev.classId && classById.has(ev.classId));
    return false;
  }

  function resetCreateForm() {
    setTitle("");
    setEventType("academic");
    setSemesterId("");
    setEndTime("");
    setLocation("");
    setDescription("");
    if (user?.role !== "cr") setClassId("");
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !title.trim() || !eventDate || !branchId) {
      setError("Please select a department, event title, and date.");
      return;
    }
    const startsDateObj = new Date(`${eventDate}T${eventTime || "09:00"}:00`);
    let endsIso: string | undefined;
    if (endTime) {
      const endsDateObj = new Date(`${eventDate}T${endTime}:00`);
      if (endsDateObj <= startsDateObj) {
        setError("End time must be after the start time.");
        return;
      }
      endsIso = endsDateObj.toISOString();
    }

    setError(null);
    setNotice(null);
    setSubmitting(true);
    const res = await createEvent({
      title: title.trim(),
      description: description.trim() || undefined,
      location: location.trim() || undefined,
      type: eventType,
      branchId,
      semesterId: semesterId || undefined,
      ...(classId ? { classId } : {}),
      startsAt: startsDateObj.toISOString(),
      ...(endsIso ? { endsAt: endsIso } : {}),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }

    const created = res.data.event;
    resetCreateForm();
    setShowCreateForm(false);
    if (created.status === "pending_approval") {
      setNotice(
        `Submitted "${created.title}" for HOD/Admin approval. It will appear to all students once approved.`,
      );
      setActiveTab("pending");
    } else {
      setNotice(`Published "${created.title}". All scoped profiles can now view it.`);
      setActiveTab("upcoming");
    }
    await loadAll();
  }

  async function handleApprove(ev: EventDto) {
    if (!isApprover) return;
    setError(null);
    setNotice(null);
    setBusyEventId(ev.id);
    const res = await approveEvent(ev.id);
    setBusyEventId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(`Approved & published "${res.data.event.title}" to everyone in the department.`);
    await loadAll();
  }

  function openPostpone(ev: EventDto) {
    const dt = new Date(ev.startsAt);
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const dd = String(dt.getDate()).padStart(2, "0");
    const hh = String(dt.getHours()).padStart(2, "0");
    const min = String(dt.getMinutes()).padStart(2, "0");
    setPostponeTargetId(ev.id);
    setPostponeDate(`${yyyy}-${mm}-${dd}`);
    setPostponeTime(`${hh}:${min}`);
    setConfirmAction(null);
  }

  async function handlePostponeSave(ev: EventDto) {
    if (!postponeDate || !postponeTime) return;
    setError(null);
    setNotice(null);
    setBusyEventId(ev.id);
    const nextIso = new Date(`${postponeDate}T${postponeTime}:00`).toISOString();
    const res = await updateEvent(ev.id, {
      startsAt: nextIso,
      isPostponed: true,
    });
    setBusyEventId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setPostponeTargetId(null);
    setNotice(`Rescheduled "${res.data.event.title}" and marked as postponed.`);
    await loadAll();
  }

  async function handleCancelEvent(ev: EventDto) {
    setError(null);
    setNotice(null);
    setBusyEventId(ev.id);
    const res = await updateEvent(ev.id, { status: "cancelled" });
    setBusyEventId(null);
    setConfirmAction(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(`Cancelled "${res.data.event.title}".`);
    setHistoryLoaded(false);
    await loadAll();
  }

  async function handleDelete(id: string) {
    if (!canManage) return;
    setError(null);
    setNotice(null);
    setBusyEventId(id);
    const res = await deleteEvent(id);
    setBusyEventId(null);
    setConfirmAction(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
    setHistoryEvents((prev) => prev.filter((ev) => ev.id !== id));
    setNotice("Event deleted from campus schedule.");
  }

  if (!user || user.id.startsWith("preview-")) {
    return (
      <div className="stack">
        <section className="card stack sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h1 className="card__title" style={{ margin: 0 }}>
                Campus Events
              </h1>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
                Demo preview — sign in to view your class-scoped events and post new announcements.
              </p>
            </div>
            <span className="badge badge--pending">Demo Preview</span>
          </div>
        </section>
        {DEMO_EVENTS.map((ev) => (
          <div key={ev.id} className="card stack sc-hover-lift">
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <strong>{ev.title}</strong>
              <span className="badge badge--ok">{ev.type.toUpperCase()}</span>
            </div>
            <div className="muted" style={{ fontSize: "0.86rem" }}>
              {new Date(ev.startsAt).toLocaleString()} · {ev.location}
            </div>
          </div>
        ))}
      </div>
    );
  }

  const upcomingEvents = events.filter((ev) => ev.status === "published" && !ev.isExpired);
  const pendingEvents = events.filter(
    (ev) => ev.status === "pending_approval" || ev.status === "draft",
  );

  const sourceList =
    activeTab === "pending"
      ? pendingEvents
      : activeTab === "history"
        ? historyEvents
        : upcomingEvents;

  const qLower = searchQuery.trim().toLowerCase();
  const visibleEvents = sourceList.filter((ev) => {
    if (typeFilter !== "all" && ev.type !== typeFilter) return false;
    if (deptNameFilter !== "all") {
      const bName = branchById.get(ev.branchId)?.name ?? "";
      if (bName !== deptNameFilter) return false;
    }
    if (qLower) {
      const hay = `${ev.title} ${ev.location ?? ""} ${ev.description ?? ""}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const hasActiveFilters =
    typeFilter !== "all" || deptNameFilter !== "all" || searchQuery.trim() !== "";

  const availableSemesters = (catalog?.semesters ?? []).filter(
    (s) => !branchId || s.branchId === branchId,
  );

  return (
    <div className="stack">
      <section className="card stack sc-enter">
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.75rem",
          }}
        >
          <div>
            <h1 className="card__title" style={{ margin: 0 }}>
              Campus Events &amp; Requirements
            </h1>
            <p className="muted" style={{ margin: "0.25rem 0 0", fontSize: "0.86rem" }}>
              {canManage
                ? "Publish department-wide or class-targeted events, approve teacher submissions, and reschedule schedules."
                : "Upcoming verified campus events for your department and joined classes."}
            </p>
          </div>
          <div className="row" style={{ gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            <span className="badge badge--ok">{upcomingEvents.length} Upcoming</span>
            {canManage && pendingEvents.length > 0 ? (
              <span className="badge badge--pending">{pendingEvents.length} Pending</span>
            ) : null}
            {canManage ? (
              <button
                type="button"
                className={showCreateForm ? "btn btn--secondary" : "btn sc-btn-primary"}
                style={{ whiteSpace: "nowrap" }}
                onClick={() => setShowCreateForm((v) => !v)}
              >
                {showCreateForm ? "Close Form" : "+ Create Event"}
              </button>
            ) : null}
          </div>
        </div>

        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "0.65rem",
            paddingTop: "0.45rem",
            borderTop: "1px solid var(--border)",
          }}
        >
          {canManage ? (
            <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={activeTab === "upcoming" ? "btn sc-btn-primary" : "btn--ghost"}
                style={{
                  whiteSpace: "nowrap",
                  borderRadius: "999px",
                  padding: "0.4rem 0.9rem",
                  cursor: "pointer",
                  ...(activeTab === "upcoming"
                    ? {}
                    : {
                        background: "transparent",
                        border: "1px solid var(--border)",
                        color: "var(--text)",
                      }),
                }}
                onClick={() => void handleTabChange("upcoming")}
              >
                Upcoming ({upcomingEvents.length})
              </button>
              <button
                type="button"
                className={activeTab === "pending" ? "btn sc-btn-primary" : "btn--ghost"}
                style={{
                  whiteSpace: "nowrap",
                  borderRadius: "999px",
                  padding: "0.4rem 0.9rem",
                  cursor: "pointer",
                  ...(activeTab === "pending"
                    ? {}
                    : {
                        background: "transparent",
                        border: "1px solid var(--border)",
                        color: "var(--text)",
                      }),
                }}
                onClick={() => void handleTabChange("pending")}
              >
                Pending Approval ({pendingEvents.length})
              </button>
              <button
                type="button"
                className={activeTab === "history" ? "btn sc-btn-primary" : "btn--ghost"}
                style={{
                  whiteSpace: "nowrap",
                  borderRadius: "999px",
                  padding: "0.4rem 0.9rem",
                  cursor: "pointer",
                  ...(activeTab === "history"
                    ? {}
                    : {
                        background: "transparent",
                        border: "1px solid var(--border)",
                        color: "var(--text)",
                      }),
                }}
                onClick={() => void handleTabChange("history")}
              >
                History
              </button>
            </div>
          ) : (
            <div />
          )}

          <div
            className="row"
            style={{
              gap: "0.5rem",
              alignItems: "center",
              flexWrap: "wrap",
              flex: "1 1 280px",
              justifyContent: "flex-end",
            }}
          >
            <input
              type="search"
              className="input sc-input"
              aria-label="Search events"
              placeholder="Search title, venue, notes…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ minWidth: "180px", maxWidth: "240px" }}
            />
            <select
              className="input sc-input"
              aria-label="Filter by department"
              value={deptNameFilter}
              onChange={(e) => setDeptNameFilter(e.target.value)}
              style={{ maxWidth: "230px" }}
            >
              <option value="all">All Departments</option>
              {filterDepartmentNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            {hasActiveFilters ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setTypeFilter("all");
                  setDeptNameFilter("all");
                  setSearchQuery("");
                }}
              >
                Reset
              </button>
            ) : null}
          </div>
        </div>

        <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className={typeFilter === "all" ? "btn sc-btn-primary" : "btn--ghost"}
            style={{
              padding: "0.35rem 0.85rem",
              fontSize: "0.82rem",
              borderRadius: "999px",
              whiteSpace: "nowrap",
              cursor: "pointer",
              ...(typeFilter === "all"
                ? {}
                : {
                    background: "transparent",
                    border: "1px solid var(--border)",
                    color: "var(--text)",
                  }),
            }}
            onClick={() => setTypeFilter("all")}
          >
            All Types
          </button>
          {EVENT_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={typeFilter === opt.value ? "btn sc-btn-primary" : "btn--ghost"}
              style={{
                padding: "0.35rem 0.85rem",
                fontSize: "0.82rem",
                borderRadius: "999px",
                whiteSpace: "nowrap",
                cursor: "pointer",
                ...(typeFilter === opt.value
                  ? {}
                  : {
                      background: "transparent",
                      border: "1px solid var(--border)",
                      color: "var(--text)",
                    }),
              }}
              onClick={() => setTypeFilter(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {error ? <div className="alert alert--error">{error}</div> : null}
        {notice ? <div className="alert alert--ok">{notice}</div> : null}
      </section>

      {canManage && showCreateForm && (
        <section className="card stack sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="card__title" style={{ margin: 0 }}>
              Create Event ({user.role.toUpperCase()})
            </h2>
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              {user.role === "teacher" && !classId
                ? "Branch-wide teacher events go to HOD for approval."
                : "Publishes immediately to selected audience."}
            </span>
          </div>
          <form className="stack" onSubmit={(e) => void handleCreate(e)}>
            <div className="grid-2">
              <label className="sc-field">
                <span className="sc-field__label">Event Title</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. AIML Technical Symposium"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Event Type</span>
                <select
                  className="input sc-input"
                  value={eventType}
                  onChange={(e) => setEventType(e.target.value as EventTypeDto)}
                >
                  {EVENT_TYPE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field" style={{ minWidth: 0 }}>
                <span className="sc-field__label">Department / Branch</span>
                <select
                  className="input sc-input"
                  style={{ width: "100%", maxWidth: "100%", boxSizing: "border-box" }}
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSemesterId("");
                  }}
                  required
                >
                  <option value="">Select branch…</option>
                  {formBranchGroups.length === 1
                    ? formBranchGroups[0]!.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.code})
                        </option>
                      ))
                    : formBranchGroups.map((group) => (
                        <optgroup key={group.id} label={group.collegeName}>
                          {group.branches.map((b) => (
                            <option key={b.id} value={b.id}>
                              {b.name} ({b.code})
                            </option>
                          ))}
                        </optgroup>
                      ))}
                </select>
              </label>
              <label className="sc-field" style={{ minWidth: 0 }}>
                <span className="sc-field__label">
                  Target Audience {user.role === "cr" ? "(Your Class)" : "(Optional)"}
                </span>
                <select
                  className="input sc-input"
                  style={{ width: "100%", maxWidth: "100%", boxSizing: "border-box" }}
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  required={user.role === "cr"}
                >
                  {user.role !== "cr" ? (
                    <option value="">Department-wide (All branch students &amp; faculty)</option>
                  ) : null}
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      Class only: {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Semester (Optional)</span>
                <select
                  className="input sc-input"
                  value={semesterId}
                  onChange={(e) => setSemesterId(e.target.value)}
                >
                  <option value="">All semesters</option>
                  {availableSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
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
                <span className="sc-field__label">Start Time</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  required
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">End Time (Optional)</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Venue / Location</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. Auditorium / Room 302"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Requirements / Notes</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. ID Card, Laptop, Lab Record"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>
            <div className="row" style={{ justifyContent: "flex-end", gap: "0.5rem" }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  resetCreateForm();
                  setShowCreateForm(false);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="btn sc-btn-primary"
                style={{ whiteSpace: "nowrap" }}
                disabled={submitting}
              >
                {submitting
                  ? "Publishing…"
                  : user.role === "teacher" && !classId
                    ? "Submit for Approval"
                    : "+ Publish Event"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="stack">
        {visibleEvents.length === 0 ? (
          <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
            <p className="muted" style={{ margin: 0 }}>
              {activeTab === "pending"
                ? "No events awaiting approval."
                : activeTab === "history"
                  ? "No past or cancelled events recorded."
                  : "No upcoming events found for your filter."}
            </p>
            {canManage && activeTab === "upcoming" && !showCreateForm ? (
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={() => setShowCreateForm(true)}
              >
                + Publish First Event
              </button>
            ) : null}
          </div>
        ) : (
          visibleEvents.map((ev) => {
            const startDt = new Date(ev.startsAt);
            const monthLabel = startDt.toLocaleString("en-US", { month: "short" }).toUpperCase();
            const dayNum = startDt.getDate();
            const statusInfo = formatEventStatus(ev);
            const editable = canEditEvent(ev);
            const isBusy = busyEventId === ev.id;
            const classObj = ev.classId ? classById.get(ev.classId) : undefined;

            return (
              <div key={ev.id} className="card stack sc-hover-lift">
                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    flexWrap: "wrap",
                    gap: "0.75rem",
                  }}
                >
                  <div className="row" style={{ gap: "0.85rem", alignItems: "flex-start" }}>
                    <div
                      style={{
                        minWidth: "56px",
                        padding: "0.45rem 0.55rem",
                        borderRadius: "10px",
                        border: "1px solid var(--border)",
                        background: "var(--surface-muted)",
                        textAlign: "center",
                        lineHeight: 1.15,
                      }}
                    >
                      <div
                        style={{
                          fontSize: "0.7rem",
                          fontWeight: 700,
                          letterSpacing: "0.06em",
                          color: "var(--accent)",
                        }}
                      >
                        {monthLabel}
                      </div>
                      <div style={{ fontSize: "1.25rem", fontWeight: 700 }}>{dayNum}</div>
                    </div>

                    <div className="stack" style={{ gap: "0.35rem" }}>
                      <div
                        className="row"
                        style={{ alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}
                      >
                        <strong style={{ fontSize: "1.08rem" }}>{ev.title}</strong>
                        <span className={`badge ${statusInfo.badgeClass}`}>{statusInfo.label}</span>
                        <span className="badge badge--ok">{ev.type.toUpperCase()}</span>
                        <span
                          className="badge"
                          style={{
                            background: "transparent",
                            border: "1px solid var(--border)",
                            color: "var(--text)",
                          }}
                        >
                          {branchById.get(ev.branchId)?.name ?? "Department"}
                        </span>
                        <span
                          className="badge"
                          style={{
                            background: "transparent",
                            border: "1px solid var(--border)",
                            color: "var(--text)",
                          }}
                        >
                          {ev.classId
                            ? `Class: ${classObj?.name ?? "Scoped Class"}`
                            : "Department-wide"}
                        </span>
                      </div>

                      <div className="muted" style={{ fontSize: "0.88rem" }}>
                        <strong>When:</strong> {startDt.toLocaleString()}
                        {ev.endsAt ? ` — ${new Date(ev.endsAt).toLocaleTimeString()}` : ""}
                        {ev.location ? ` · Location: ${ev.location}` : ""}
                      </div>

                      {ev.description ? (
                        <div className="muted" style={{ fontSize: "0.88rem" }}>
                          <strong>Requirements:</strong> {ev.description}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {editable ? (
                    <div
                      className="row"
                      style={{ gap: "0.4rem", alignItems: "center", flexWrap: "wrap" }}
                    >
                      {isApprover && (ev.status === "pending_approval" || ev.status === "draft") ? (
                        <button
                          type="button"
                          className="btn sc-btn-primary"
                          disabled={isBusy}
                          onClick={() => void handleApprove(ev)}
                        >
                          {isBusy ? "Approving…" : "Approve & Publish"}
                        </button>
                      ) : null}

                      {ev.status === "published" && !ev.isExpired ? (
                        <button
                          type="button"
                          className="btn btn--secondary"
                          disabled={isBusy}
                          onClick={() =>
                            postponeTargetId === ev.id
                              ? setPostponeTargetId(null)
                              : openPostpone(ev)
                          }
                        >
                          {postponeTargetId === ev.id ? "Close" : "Postpone"}
                        </button>
                      ) : null}

                      {(ev.status === "published" || ev.status === "pending_approval") &&
                      confirmAction?.id !== ev.id ? (
                        <button
                          type="button"
                          className="btn btn--secondary"
                          disabled={isBusy}
                          onClick={() => setConfirmAction({ id: ev.id, kind: "cancel" })}
                        >
                          Cancel Event
                        </button>
                      ) : null}

                      {confirmAction?.id === ev.id ? (
                        <>
                          <button
                            type="button"
                            className="btn btn--danger"
                            disabled={isBusy}
                            onClick={() =>
                              void (confirmAction.kind === "delete"
                                ? handleDelete(ev.id)
                                : handleCancelEvent(ev))
                            }
                          >
                            {isBusy
                              ? "Working…"
                              : confirmAction.kind === "delete"
                                ? "Confirm Delete"
                                : "Confirm Cancel"}
                          </button>
                          <button
                            type="button"
                            className="btn btn--secondary"
                            disabled={isBusy}
                            onClick={() => setConfirmAction(null)}
                          >
                            Keep
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="btn btn--danger"
                          disabled={isBusy}
                          onClick={() => setConfirmAction({ id: ev.id, kind: "delete" })}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>

                {editable && postponeTargetId === ev.id ? (
                  <div
                    className="row"
                    style={{
                      gap: "0.5rem",
                      alignItems: "flex-end",
                      flexWrap: "wrap",
                      paddingTop: "0.65rem",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <label className="sc-field">
                      <span className="sc-field__label">New Date</span>
                      <input
                        type="date"
                        className="input sc-input"
                        value={postponeDate}
                        onChange={(e) => setPostponeDate(e.target.value)}
                      />
                    </label>
                    <label className="sc-field">
                      <span className="sc-field__label">New Time</span>
                      <input
                        type="time"
                        className="input sc-input"
                        value={postponeTime}
                        onChange={(e) => setPostponeTime(e.target.value)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn sc-btn-primary"
                      disabled={isBusy}
                      onClick={() => void handlePostponeSave(ev)}
                    >
                      {isBusy ? "Saving…" : "Save New Schedule"}
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
