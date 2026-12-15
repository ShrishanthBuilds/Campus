"use client";

import { useEffect, useState, type FormEvent } from "react";
import type { AcademicCatalogPayload, AuthenticatedUser, EventDto } from "@smartcampus/contracts";
import {
  createEvent,
  deleteEvent,
  fetchAssociations,
  fetchCurrentUser,
  fetchEvents,
  fetchOnboardingCatalog,
  type AssociationClassDto,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { DEMO_EVENTS } from "../../lib/demo-data";

export default function EventsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [events, setEvents] = useState<EventDto[]>([]);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [classes, setClasses] = useState<AssociationClassDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState("all");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [branchId, setBranchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [classId, setClassId] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventTime, setEventTime] = useState("09:30");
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

    const [evRes, catRes, assocRes] = await Promise.all([
      fetchEvents({ limit: 80 }),
      fetchOnboardingCatalog(),
      u.role === "hod" || u.role === "teacher" || u.role === "cr" || u.role === "admin"
        ? fetchAssociations()
        : Promise.resolve(null),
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

  if (loading) {
    return <LoadingScreen message="Loading campus events..." />;
  }

  const branchNameMap = new Map((catalog?.branches ?? []).map((b) => [b.id, b.name]));
  const canManage =
    user !== null &&
    (user.role === "hod" || user.role === "teacher" || user.role === "cr" || user.role === "admin");

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!canManage || !title.trim() || !eventDate || !branchId) {
      setError("Please select a branch/department, event title, and date.");
      return;
    }
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const startsIso = new Date(`${eventDate}T${eventTime || "09:00"}:00`).toISOString();
    const res = await createEvent({
      title: title.trim(),
      description: description.trim() || undefined,
      location: location.trim() || undefined,
      type: "academic",
      branchId,
      semesterId: semesterId || undefined,
      ...(classId ? { classId } : {}),
      startsAt: startsIso,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setTitle("");
    setDescription("");
    setLocation("");
    setNotice(`Published event "${res.data.event.title}".`);
    await loadAll();
  }

  async function handleDelete(id: string) {
    if (!canManage) return;
    setError(null);
    setNotice(null);
    setDeletingId(id);
    const res = await deleteEvent(id);
    setDeletingId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setEvents((prev) => prev.filter((ev) => ev.id !== id));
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

  const visibleEvents = events.filter(
    (ev) => branchFilter === "all" || ev.branchId === branchFilter,
  );
  const availableSemesters = (catalog?.semesters ?? []).filter(
    (s) => !branchId || s.branchId === branchId,
  );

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
                ? "Create and publish verified department or class-scoped events directly to students."
                : "Upcoming verified campus events for your assigned classes and branch."}
            </p>
          </div>
          <select
            className="input sc-input"
            aria-label="Filter by department"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          >
            <option value="all">All Departments</option>
            {(catalog?.branches ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        {error ? <div className="alert alert--error">{error}</div> : null}
        {notice ? <div className="alert alert--ok">{notice}</div> : null}
      </section>

      {canManage && (
        <section className="card stack sc-enter">
          <h2 className="card__title" style={{ margin: 0 }}>
            Add Event ({user.role.toUpperCase()})
          </h2>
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
                <span className="sc-field__label">Department / Branch</span>
                <select
                  className="input sc-input"
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSemesterId("");
                  }}
                  required
                >
                  <option value="">Select branch…</option>
                  {(catalog?.branches ?? []).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </label>
              {classes.length > 0 && (
                <label className="sc-field">
                  <span className="sc-field__label">
                    Target Class {user.role === "cr" ? "(Required for CR)" : "(Optional)"}
                  </span>
                  <select
                    className="input sc-input"
                    value={classId}
                    onChange={(e) => setClassId(e.target.value)}
                    required={user.role === "cr"}
                  >
                    {user.role !== "cr" ? <option value="">Entire branch</option> : null}
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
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
                <span className="sc-field__label">Event Time</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={eventTime}
                  onChange={(e) => setEventTime(e.target.value)}
                  required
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
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn sc-btn-primary" disabled={submitting}>
                {submitting ? "Publishing…" : "+ Publish Event"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="stack">
        {visibleEvents.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0, textAlign: "center" }}>
              No upcoming events found for your filter.
            </p>
          </div>
        ) : (
          visibleEvents.map((ev) => (
            <div key={ev.id} className="card stack sc-hover-lift">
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
                  <strong style={{ fontSize: "1.05rem" }}>{ev.title}</strong>
                  <span className="badge badge--ok">
                    {branchNameMap.get(ev.branchId) ?? ev.type.toUpperCase()}
                  </span>
                  <span className="badge badge--pending">{ev.status}</span>
                </div>
                {canManage && (
                  <button
                    type="button"
                    className="btn btn--danger"
                    disabled={deletingId === ev.id}
                    onClick={() => void handleDelete(ev.id)}
                  >
                    {deletingId === ev.id ? "Deleting…" : "Delete"}
                  </button>
                )}
              </div>
              <div className="muted" style={{ fontSize: "0.88rem" }}>
                <strong>When:</strong> {new Date(ev.startsAt).toLocaleString()}
                {ev.location ? ` · Location: ${ev.location}` : ""}
              </div>
              {ev.description ? (
                <div className="muted" style={{ fontSize: "0.88rem" }}>
                  <strong>Details:</strong> {ev.description}
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
