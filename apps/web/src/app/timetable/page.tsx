"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  CurrentAndNextClassPayload,
  TimetableCellDto,
} from "@smartcampus/contracts";
import {
  createTimetableEntry,
  fetchAcademicSubjects,
  fetchAssociations,
  fetchCurrentAndNextClass,
  fetchCurrentUser,
  fetchOnboardingCatalog,
  fetchTimetable,
  uploadClassTimetable,
  type AssociationDto,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { TiltCard } from "../../components/TiltCard";
import { DEMO_CLASSES } from "../../lib/demo-data";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function formatUtcTime(iso: string): string {
  const date = new Date(iso);
  const hh = String(date.getUTCHours()).padStart(2, "0");
  const mm = String(date.getUTCMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

export default function TimetablePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [entries, setEntries] = useState<TimetableCellDto[]>([]);
  const [nowClasses, setNowClasses] = useState<CurrentAndNextClassPayload | null>(null);
  const [associations, setAssociations] = useState<AssociationDto[]>([]);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [subjects, setSubjects] = useState<
    Array<{ id: string; name: string; code: string; branchId: string; semesterId: string | null }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Teacher / HOD file upload state
  const [selectedClassId, setSelectedClassId] = useState("");
  const [uploading, setUploading] = useState(false);

  // HOD Make Timetable Entry state
  const [sectionId, setSectionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [dayOfWeek, setDayOfWeek] = useState(1);
  const [startHHMM, setStartHHMM] = useState("09:00");
  const [endHHMM, setEndHHMM] = useState("10:00");
  const [creating, setCreating] = useState(false);

  async function loadAll() {
    setError(null);
    const me = await fetchCurrentUser();
    if (!me.ok) {
      setUser(null);
      setLoading(false);
      return;
    }
    const current = me.data.user;
    setUser(current);

    const [ttRes, nowRes] = await Promise.all([fetchTimetable(), fetchCurrentAndNextClass()]);
    if (ttRes.ok) setEntries(ttRes.data.entries);
    else setError(ttRes.error.message);
    if (nowRes.ok) setNowClasses(nowRes.data);

    if (current.role === "teacher" || current.role === "hod" || current.role === "admin") {
      const assocRes = await fetchAssociations();
      if (assocRes.ok) {
        setAssociations(assocRes.data.associations);
        const allClasses = assocRes.data.associations.flatMap((a) => a.classes);
        const firstManaged =
          current.role === "teacher"
            ? allClasses.find((c) => c.classTeacher?.id === current.id)
            : allClasses[0];
        if (firstManaged) {
          setSelectedClassId((prev) => prev || firstManaged.id);
        }
      }
    }

    if (current.role === "hod" || current.role === "admin") {
      const [catRes, subRes] = await Promise.all([
        fetchOnboardingCatalog(),
        fetchAcademicSubjects(),
      ]);
      if (catRes.ok) {
        setCatalog(catRes.data);
        if (catRes.data.sections[0]) {
          setSectionId((prev) => prev || catRes.data.sections[0]!.id);
        }
      }
      if (subRes.ok) {
        setSubjects(subRes.data.subjects);
        if (subRes.data.subjects[0]) {
          setSubjectId((prev) => prev || subRes.data.subjects[0]!.id);
        }
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
    const onRoleSync = () => void loadAll();
    window.addEventListener("sc-role-synced", onRoleSync);
    return () => window.removeEventListener("sc-role-synced", onRoleSync);
  }, []);

  const manageableClasses = useMemo(() => {
    const all = associations.flatMap((a) =>
      a.classes.map((c) => ({ ...c, associationName: a.name })),
    );
    if (!user) return [];
    if (user.role === "teacher") {
      return all.filter((c) => c.classTeacher?.id === user.id);
    }
    return all;
  }, [associations, user]);

  const selectedClass = useMemo(
    () => manageableClasses.find((c) => c.id === selectedClassId) ?? null,
    [manageableClasses, selectedClassId],
  );

  async function handleUploadClassTimetable(file: File | null) {
    if (!file || !selectedClassId) return;
    setError(null);
    setNotice(null);
    setUploading(true);
    const res = await uploadClassTimetable(selectedClassId, file);
    setUploading(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(
      `Uploaded timetable "${res.data.sourceName ?? file.name}" (${res.data.entries.length} entries).`,
    );
    await loadAll();
  }

  async function handleMakeTimetableEntry(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!sectionId || !subjectId) {
      setError("Please select both a section and a subject.");
      return;
    }
    const [sh, sm] = startHHMM.split(":").map(Number);
    const [eh, em] = endHHMM.split(":").map(Number);
    if (
      sh === undefined ||
      sm === undefined ||
      eh === undefined ||
      em === undefined ||
      sh * 60 + sm >= eh * 60 + em
    ) {
      setError("End time must be after start time.");
      return;
    }
    const startsAt = new Date(Date.UTC(2026, 0, 5 + (dayOfWeek - 1), sh, sm, 0)).toISOString();
    const endsAt = new Date(Date.UTC(2026, 0, 5 + (dayOfWeek - 1), eh, em, 0)).toISOString();

    setCreating(true);
    const res = await createTimetableEntry({
      sectionId,
      subjectId,
      dayOfWeek,
      startsAt,
      endsAt,
    });
    setCreating(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice("Timetable entry created.");
    await loadAll();
  }

  if (loading) {
    return <LoadingScreen message="Loading timetable…" />;
  }

  if (!user) {
    return (
      <div className="stack">
        <section className="card sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h1 className="card__title" style={{ margin: 0 }}>
                Timetable <span className="badge badge--pending">Demo Preview</span>
              </h1>
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                Sign in to view your live class schedule.
              </p>
            </div>
          </div>
        </section>
        <section className="card stack sc-enter sc-enter--d1">
          {DEMO_CLASSES.map((c) => (
            <div key={c.id} className="list-item" style={{ borderLeft: `4px solid ${c.colorHex}` }}>
              <strong>
                {c.code} · {c.subject}
              </strong>
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                {c.day} · {c.time} · {c.teacher}
              </div>
            </div>
          ))}
        </section>
      </div>
    );
  }

  const isTeacher = user.role === "teacher";
  const isHodOrAdmin = user.role === "hod" || user.role === "admin";

  return (
    <div className="stack">
      {error ? <div className="alert alert--error">{error}</div> : null}
      {notice ? <div className="alert alert--ok">{notice}</div> : null}

      <div className="grid sc-enter">
        <TiltCard className={`card ${nowClasses?.currentClass ? "sc-tt-current" : ""}`}>
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="card__title" style={{ margin: 0 }}>
              Current Class
            </h2>
            {nowClasses?.currentClass && (
              <svg width="28" height="28" viewBox="0 0 36 36" aria-hidden="true">
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="var(--border)"
                  strokeWidth="3.5"
                />
                <circle
                  cx="18"
                  cy="18"
                  r="14"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="3.5"
                  strokeDasharray="88"
                  strokeDashoffset="28"
                  strokeLinecap="round"
                  transform="rotate(-90 18 18)"
                />
              </svg>
            )}
          </div>
          {nowClasses?.currentClass ? (
            <div
              className="badge sc-tilt__layer"
              style={{
                marginTop: "0.5rem",
                backgroundColor: `${nowClasses.currentClass.subject.colorSlot.hexColor}1a`,
                color: nowClasses.currentClass.subject.colorSlot.hexColor,
                border: `1px solid ${nowClasses.currentClass.subject.colorSlot.hexColor}`,
              }}
            >
              {nowClasses.currentClass.subject.name} (
              {formatUtcTime(nowClasses.currentClass.startsAt)}–
              {formatUtcTime(nowClasses.currentClass.endsAt)})
            </div>
          ) : (
            <p className="muted" style={{ marginTop: "0.5rem" }}>
              No class in session right now.
            </p>
          )}
        </TiltCard>

        <TiltCard className="card">
          <h2 className="card__title">Next Class</h2>
          {nowClasses?.nextClass ? (
            <div
              className="badge sc-tilt__layer"
              style={{
                backgroundColor: `${nowClasses.nextClass.subject.colorSlot.hexColor}1a`,
                color: nowClasses.nextClass.subject.colorSlot.hexColor,
                border: `1px solid ${nowClasses.nextClass.subject.colorSlot.hexColor}`,
              }}
            >
              {nowClasses.nextClass.subject.name} (
              {DAY_NAMES[nowClasses.nextClass.dayOfWeek - 1] ?? ""}{" "}
              {formatUtcTime(nowClasses.nextClass.startsAt)}–
              {formatUtcTime(nowClasses.nextClass.endsAt)})
            </div>
          ) : (
            <p className="muted">No upcoming classes scheduled.</p>
          )}
        </TiltCard>
      </div>

      {(isTeacher || isHodOrAdmin) && (
        <section className="card stack">
          <h2 className="card__title" style={{ margin: 0 }}>
            {isHodOrAdmin ? "Upload Timetable for Any Class" : "Upload Class Timetable"}
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
            Upload an image, Word document (.docx), PDF, or text file for a class you manage.
          </p>
          {manageableClasses.length === 0 ? (
            <p className="muted">
              No managed classes found yet.{" "}
              {isTeacher
                ? "Request a class in Associations to upload its timetable."
                : "Create an association and classes first."}
            </p>
          ) : (
            <div className="row" style={{ gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <select
                className="select sc-input"
                aria-label="Select managed class"
                value={selectedClassId}
                onChange={(e) => setSelectedClassId(e.target.value)}
                style={{ minWidth: "240px" }}
              >
                {manageableClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.associationName} — {c.name}
                  </option>
                ))}
              </select>
              <label className="btn sc-btn-primary" style={{ cursor: "pointer" }}>
                {uploading ? "Uploading…" : "Upload Timetable"}
                <input
                  type="file"
                  accept="image/*,.doc,.docx,.pdf,.txt,.csv,.md"
                  style={{ display: "none" }}
                  disabled={uploading || !selectedClassId}
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    e.target.value = "";
                    void handleUploadClassTimetable(file);
                  }}
                />
              </label>
            </div>
          )}

          {selectedClass && (selectedClass.timetableEntries?.length ?? 0) > 0 ? (
            <div className="stack" style={{ gap: "4px", marginTop: "6px" }}>
              <strong style={{ fontSize: "0.9rem" }}>
                {selectedClass.name} Timetable
                {selectedClass.timetableSourceName ? ` (${selectedClass.timetableSourceName})` : ""}
              </strong>
              {selectedClass.timetableEntries!.slice(0, 10).map((entry, idx) => (
                <div key={idx} className="muted" style={{ fontSize: "0.85rem" }}>
                  <strong>{entry.dayLabel}</strong> · {entry.timeSlot} — {entry.subjectLabel}
                </div>
              ))}
            </div>
          ) : null}
        </section>
      )}

      {isHodOrAdmin && (
        <section className="card stack">
          <h2 className="card__title" style={{ margin: 0 }}>
            Make Timetable Entry (HOD)
          </h2>
          <form className="grid-2" onSubmit={handleMakeTimetableEntry}>
            <label className="sc-field">
              <span className="sc-field__label">Section</span>
              <select
                className="select sc-input"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
                required
              >
                <option value="">Select section…</option>
                {(catalog?.sections ?? []).slice(0, 120).map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Subject</span>
              <select
                className="select sc-input"
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                required
              >
                <option value="">Select subject…</option>
                {subjects.slice(0, 150).map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.code} — {sub.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Day</span>
              <select
                className="select sc-input"
                value={dayOfWeek}
                onChange={(e) => setDayOfWeek(Number(e.target.value))}
              >
                {DAY_NAMES.map((day, idx) => (
                  <option key={day} value={idx + 1}>
                    {day}
                  </option>
                ))}
              </select>
            </label>
            <div className="row" style={{ gap: "8px" }}>
              <label className="sc-field" style={{ flex: 1 }}>
                <span className="sc-field__label">Start</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={startHHMM}
                  onChange={(e) => setStartHHMM(e.target.value)}
                  required
                />
              </label>
              <label className="sc-field" style={{ flex: 1 }}>
                <span className="sc-field__label">End</span>
                <input
                  type="time"
                  className="input sc-input"
                  value={endHHMM}
                  onChange={(e) => setEndHHMM(e.target.value)}
                  required
                />
              </label>
            </div>
            <div>
              <button type="submit" className="btn sc-btn-primary" disabled={creating}>
                {creating ? "Saving…" : "Make Timetable Entry"}
              </button>
            </div>
          </form>
        </section>
      )}

      <section className="card stack">
        <h1 className="card__title">Weekly Timetable</h1>
        {entries.length === 0 ? (
          <p className="muted">No timetable entries available for your current scope.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Day</th>
                <th>Time</th>
                <th>Subject</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((cell, idx) => (
                <tr key={cell.id} className="sc-tt-day" style={{ ["--i" as string]: idx }}>
                  <td>{DAY_NAMES[cell.dayOfWeek - 1] ?? `Day ${cell.dayOfWeek}`}</td>
                  <td>
                    {formatUtcTime(cell.startsAt)}–{formatUtcTime(cell.endsAt)}
                  </td>
                  <td>
                    <span
                      className="badge"
                      style={{
                        backgroundColor: `${cell.subject.colorSlot.hexColor}1a`,
                        color: cell.subject.colorSlot.hexColor,
                        border: `1px solid ${cell.subject.colorSlot.hexColor}`,
                      }}
                    >
                      {cell.subject.name}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
