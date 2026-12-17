"use client";

import { useState, type FormEvent } from "react";
import type { ClassRoomDto, EventDto, EventTypeDto, UserRole } from "@smartcampus/contracts";
import { createEvent } from "../../lib/api";

export function ClassEventsPanel({
  selectedClass,
  userRole,
  classEvents,
  onCreated,
  onError,
}: {
  readonly selectedClass: ClassRoomDto;
  readonly userRole: UserRole;
  readonly classEvents: readonly EventDto[];
  readonly onCreated: (title: string) => Promise<void>;
  readonly onError: (message: string) => void;
}) {
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState<EventTypeDto>("academic");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:30");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  const canCreate =
    selectedClass.isTeacherInClass || selectedClass.isCrInClass || userRole === "admin";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !date) {
      onError("Please provide an event title and date.");
      return;
    }
    setCreating(true);
    const startsAt = new Date(`${date}T${time || "09:30"}:00`).toISOString();
    const res = await createEvent({
      title: title.trim(),
      type,
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(location.trim() ? { location: location.trim() } : {}),
      ...(selectedClass.branchId ? { branchId: selectedClass.branchId } : {}),
      ...(selectedClass.semesterId ? { semesterId: selectedClass.semesterId } : {}),
      classId: selectedClass.id,
      startsAt,
    });
    setCreating(false);
    if (!res.ok) {
      onError(res.error.message);
      return;
    }
    const createdTitle = res.data.event.title;
    setTitle("");
    setDate("");
    setLocation("");
    setDescription("");
    setShowForm(false);
    await onCreated(createdTitle);
  }

  return (
    <div className="stack">
      <div
        className="row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "8px",
        }}
      >
        <h2 className="card__title" style={{ margin: 0 }}>
          Class Events — {selectedClass.name}
        </h2>
        <div className="row" style={{ gap: "8px" }}>
          {canCreate && (
            <button
              type="button"
              className="btn sc-btn-primary"
              onClick={() => setShowForm((v) => !v)}
            >
              {showForm ? "Cancel" : "+ Create Event"}
            </button>
          )}
        </div>
      </div>

      {showForm && canCreate && (
        <form
          className="list-item stack"
          style={{ gap: "10px", padding: "14px" }}
          onSubmit={(e) => void handleSubmit(e)}
        >
          <strong style={{ fontSize: "0.95rem" }}>New Event for {selectedClass.name}</strong>
          <div className="grid-2">
            <label className="sc-field">
              <span className="sc-field__label">Event Title</span>
              <input
                type="text"
                className="input sc-input"
                placeholder="e.g. Lab Assessment 2"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Event Type</span>
              <select
                className="select sc-input"
                value={type}
                onChange={(e) => setType(e.target.value as EventTypeDto)}
              >
                <option value="academic">Academic</option>
                <option value="exam">Exam</option>
                <option value="hackathon">Hackathon</option>
                <option value="assignment">Assignment</option>
                <option value="holiday">Holiday</option>
                <option value="announcement">Announcement</option>
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Date</span>
              <input
                type="date"
                className="input sc-input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Start Time</span>
              <input
                type="time"
                className="input sc-input"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                required
              />
            </label>
          </div>
          <label className="sc-field">
            <span className="sc-field__label">Location (optional)</span>
            <input
              type="text"
              className="input sc-input"
              placeholder="e.g. Seminar Hall / Room 302"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </label>
          <label className="sc-field">
            <span className="sc-field__label">Details (optional)</span>
            <textarea
              className="input sc-input"
              rows={2}
              placeholder="Instructions or agenda for students…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
            <button type="submit" className="btn sc-btn-primary" disabled={creating}>
              {creating ? "Publishing…" : "Publish Class Event"}
            </button>
          </div>
        </form>
      )}

      {classEvents.length === 0 ? (
        <p className="muted">No upcoming events scheduled for this class.</p>
      ) : (
        <div className="stack" style={{ gap: "8px" }}>
          {classEvents.map((ev) => (
            <div key={ev.id} className="list-item">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{ev.title}</strong>
                <span className="badge badge--ok">{ev.type}</span>
              </div>
              <div className="muted" style={{ fontSize: "0.82rem" }}>
                {new Date(ev.startsAt).toLocaleString()}
                {ev.location ? ` · ${ev.location}` : ""}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
