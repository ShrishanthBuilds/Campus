"use client";

import { useEffect, useState, type FormEvent } from "react";
import type {
  AcademicCatalogPayload,
  AssignmentDto,
  AssignmentSubmissionDto,
  AuthenticatedUser,
  ClassRoomDto,
  SubjectDto,
} from "@smartcampus/contracts";
import {
  apiBaseUrl,
  createAssignment,
  deleteAssignment,
  fetchAssignments,
  fetchAssignmentSubmissions,
  fetchClasses,
  fetchCurrentUser,
  fetchOnboardingCatalog,
  fetchUserProfile,
  gradeAssignmentSubmission,
  submitAssignment,
} from "../lib/api";
import { LoadingScreen } from "./LoadingScreen";
import { DEMO_EVENTS, DEMO_NOTES } from "../lib/demo-data";

export function AssignmentsWorkspace({ initialClassId }: { readonly initialClassId?: string }) {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [assignments, setAssignments] = useState<AssignmentDto[]>([]);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [classes, setClasses] = useState<ClassRoomDto[]>([]);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form modal state (Teacher / CR / Admin)
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [classId, setClassId] = useState(initialClassId ?? "");
  const [branchId, setBranchId] = useState("");
  const [subjectChoice, setSubjectChoice] = useState("");
  const [dueAt, setDueAt] = useState("");
  const [creating, setCreating] = useState(false);
  const [teacherDefaultSubjectHint, setTeacherDefaultSubjectHint] = useState<string | null>(null);

  // Student submit modal
  const [submittingTarget, setSubmittingTarget] = useState<AssignmentDto | null>(null);
  const [submitContent, setSubmitContent] = useState("");
  const [submitUrl, setSubmitUrl] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);

  // Teacher / CR submissions drawer
  const [reviewingTarget, setReviewingTarget] = useState<AssignmentDto | null>(null);
  const [submissions, setSubmissions] = useState<AssignmentSubmissionDto[]>([]);
  const [gradeDrafts, setGradeDrafts] = useState<
    Record<string, { marks: string; feedback: string }>
  >({});

  async function loadAll() {
    setError(null);
    const me = await fetchCurrentUser();
    const u = me.ok ? me.data.user : null;
    setUser(u);
    if (!u || u.id.startsWith("preview-")) {
      setLoading(false);
      return;
    }

    const [assignRes, catRes, clsRes, subJson, profRes] = await Promise.all([
      fetchAssignments(),
      fetchOnboardingCatalog(),
      fetchClasses(),
      fetch(`${apiBaseUrl()}/academic/subjects`, { credentials: "include", cache: "no-store" })
        .then((r) => r.json())
        .catch(() => ({ ok: false })),
      u.role === "teacher" ? fetchUserProfile() : Promise.resolve(null),
    ]);

    if (assignRes.ok) {
      setAssignments(assignRes.data.assignments);
    } else {
      setError(assignRes.error.message);
    }
    if (catRes.ok) {
      setCatalog(catRes.data);
      setBranchId((prev) => prev || u.branchIds[0] || catRes.data.branches[0]?.id || "");
    }
    let resolvedClasses: ClassRoomDto[] = [];
    if (clsRes && clsRes.ok) {
      resolvedClasses = clsRes.data.classes;
      setClasses(resolvedClasses);
      const targetClassId = initialClassId || resolvedClasses[0]?.id || "";
      if (targetClassId) {
        setClassId((prev) => prev || targetClassId);
        const scopedClass = resolvedClasses.find((c) => c.id === targetClassId);
        if (scopedClass?.branchId) setBranchId(scopedClass.branchId);
      }
    }
    const loadedSubjects: SubjectDto[] =
      subJson?.ok && Array.isArray(subJson.data?.subjects)
        ? (subJson.data.subjects as SubjectDto[])
        : [];
    if (loadedSubjects.length > 0) {
      setSubjects(loadedSubjects);
    }
    if (profRes && profRes.ok && profRes.data.teachingPreferences) {
      const prefs = profRes.data.teachingPreferences;
      const targetCid = initialClassId || resolvedClasses[0]?.id || "";
      const classSpecific = targetCid ? prefs.subjectsByClass?.[targetCid]?.[0] : undefined;
      const firstTaught = classSpecific ?? prefs.subjects[0] ?? null;
      if (firstTaught) {
        setTeacherDefaultSubjectHint(firstTaught);
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
  }, []);

  if (loading) return <LoadingScreen message="Loading assignments..." />;

  if (!user || user.id.startsWith("preview-")) {
    return (
      <div className="stack">
        <div className="card row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              Assignments
            </h1>
            <p className="muted" style={{ margin: "0.25rem 0 0" }}>
              Demo preview — sign in to create class assignments or submit solutions.
            </p>
          </div>
          <span className="badge badge--pending">Demo Preview</span>
        </div>

        <div className="grid-2">
          <section className="card">
            <h2 className="card__title">Upcoming Deadlines</h2>
            <div className="stack">
              {DEMO_EVENTS.filter((e) => e.type === "assignment").map((ev) => (
                <div key={ev.id} className="list-item">
                  <strong>{ev.title}</strong>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    Due: {new Date(ev.startsAt).toLocaleString()} · {ev.location}
                  </div>
                </div>
              ))}
            </div>
          </section>
          <section className="card">
            <h2 className="card__title">Assignment Resources</h2>
            <div className="stack">
              {DEMO_NOTES.filter((n) => n.category === "assignment").map((n) => (
                <div key={n.id} className="list-item">
                  <strong>{n.title}</strong>
                  <div className="muted" style={{ fontSize: "0.85rem" }}>
                    {n.subject}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  const canCreate = user.role === "teacher" || user.role === "cr" || user.role === "admin";
  const canSubmit = user.role === "student" || user.role === "cr";
  const canGrade = user.role === "teacher" || user.role === "admin";
  const activeClassId = initialClassId || classId || classes[0]?.id || "";
  const activeClass = classes.find((c) => c.id === activeClassId) ?? null;
  const visibleAssignments = initialClassId
    ? assignments.filter((a) => a.classId === initialClassId)
    : assignments;

  // Build available subjects from the class's schedule subjects + matching branch catalog subjects
  const classSubjectOptions: Array<{ value: string; label: string }> = (() => {
    const options: Array<{ value: string; label: string }> = [];
    const seenNames = new Set<string>();
    const activeBranchId = activeClass?.branchId || branchId;

    const matchingCatalog = subjects.filter(
      (s) => !activeBranchId || s.branchId === activeBranchId,
    );
    const scheduleNames = new Set<string>(activeClass?.classSubjects ?? []);
    if (activeClass?.timetableEntries) {
      for (const entry of activeClass.timetableEntries) {
        const clean = entry.subject.replace(/\((?:B\d+|Batch\s*\d+|Lab|Tutorial)\)/gi, "").trim();
        if (clean && !/^(?:tea|lunch)?\s*break$/i.test(clean)) {
          scheduleNames.add(clean);
        }
      }
    }

    for (const schedName of scheduleNames) {
      const norm = schedName.toLowerCase();
      if (seenNames.has(norm)) continue;
      seenNames.add(norm);
      const catalogMatch = matchingCatalog.find(
        (s) => s.name.toLowerCase() === norm || s.code.toLowerCase() === norm,
      );
      if (catalogMatch) {
        options.push({
          value: `id:${catalogMatch.id}`,
          label: `${catalogMatch.code} — ${catalogMatch.name}`,
        });
      } else {
        options.push({
          value: `label:${schedName}`,
          label: schedName,
        });
      }
    }

    for (const s of matchingCatalog) {
      const norm = s.name.toLowerCase();
      if (seenNames.has(norm)) continue;
      seenNames.add(norm);
      options.push({
        value: `id:${s.id}`,
        label: `${s.code} — ${s.name}`,
      });
    }
    return options;
  })();

  function openGiveAssignmentModal() {
    setError(null);
    setNotice(null);
    // Default teacher's subject to what they teach in this class
    if (!subjectChoice && teacherDefaultSubjectHint) {
      const hintNorm = teacherDefaultSubjectHint.toLowerCase();
      const matched = classSubjectOptions.find(
        (opt) =>
          opt.label.toLowerCase() === hintNorm ||
          opt.label.toLowerCase().includes(hintNorm) ||
          hintNorm.includes(opt.label.toLowerCase()),
      );
      if (matched) {
        setSubjectChoice(matched.value);
      } else {
        setSubjectChoice(`label:${teacherDefaultSubjectHint}`);
      }
    }
    setShowCreateModal(true);
  }

  async function handleCreateAssignment(e: FormEvent) {
    e.preventDefault();
    const resolvedBranchId = activeClass?.branchId || branchId || catalog?.branches[0]?.id || "";
    if (!title.trim() || !dueAt) {
      setError("Title and due date are required.");
      return;
    }
    if (!activeClassId && !resolvedBranchId) {
      setError("Class or branch context is required.");
      return;
    }
    setError(null);
    setNotice(null);
    setCreating(true);
    const selectedSubjectId = subjectChoice.startsWith("id:") ? subjectChoice.slice(3) : undefined;
    const selectedSubjectLabel = subjectChoice.startsWith("label:")
      ? subjectChoice.slice(6)
      : undefined;

    const res = await createAssignment({
      title: title.trim(),
      description: description.trim() || undefined,
      ...(activeClassId ? { classId: activeClassId } : {}),
      ...(resolvedBranchId ? { branchId: resolvedBranchId } : {}),
      ...(selectedSubjectId ? { subjectId: selectedSubjectId } : {}),
      ...(selectedSubjectLabel ? { subjectLabel: selectedSubjectLabel } : {}),
      dueAt: new Date(dueAt).toISOString(),
      maxMarks: 100,
    });
    setCreating(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setTitle("");
    setDescription("");
    setSubjectChoice("");
    setDueAt("");
    setShowCreateModal(false);
    setNotice(`Assignment "${res.data.assignment.title}" published.`);
    await loadAll();
  }

  async function handleSubmitWork(e: FormEvent) {
    e.preventDefault();
    if (!submittingTarget) return;
    setError(null);
    setNotice(null);
    setSubmitBusy(true);
    const res = await submitAssignment(submittingTarget.id, {
      content: submitContent.trim() || undefined,
      attachmentUrl: submitUrl.trim() || undefined,
    });
    setSubmitBusy(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(`Submitted "${submittingTarget.title}" (${res.data.submission.status}).`);
    setSubmittingTarget(null);
    setSubmitContent("");
    setSubmitUrl("");
    await loadAll();
  }

  async function openSubmissions(assignment: AssignmentDto) {
    setError(null);
    setReviewingTarget(assignment);
    const res = await fetchAssignmentSubmissions(assignment.id);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setSubmissions(res.data.submissions);
    const drafts: Record<string, { marks: string; feedback: string }> = {};
    for (const s of res.data.submissions) {
      drafts[s.id] = {
        marks: s.marks !== null ? String(s.marks) : "",
        feedback: s.feedback ?? "",
      };
    }
    setGradeDrafts(drafts);
  }

  async function handleGradeSubmission(submissionId: string) {
    if (!reviewingTarget) return;
    const draft = gradeDrafts[submissionId];
    if (!draft) return;
    const marksNum = Number.parseInt(draft.marks, 10);
    if (Number.isNaN(marksNum) || marksNum < 0) {
      setError("Enter a valid non-negative numeric mark.");
      return;
    }
    const res = await gradeAssignmentSubmission(reviewingTarget.id, submissionId, {
      marks: marksNum,
      feedback: draft.feedback.trim() || undefined,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setSubmissions((prev) =>
      prev.map((s) => (s.id === submissionId ? { ...s, ...res.data.submission } : s)),
    );
    setNotice("Submission graded and student notified.");
  }

  return (
    <div className="stack">
      <section className="card stack sc-enter">
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              Assignments
            </h1>
            <p className="muted" style={{ margin: "0.25rem 0 0" }}>
              {canCreate
                ? "Give assignments for your class and track student completion."
                : "View your class assignments, due dates, grades, and submit work directly."}
            </p>
          </div>
          <div className="row" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="badge badge--ok">{visibleAssignments.length} active</span>
            {canCreate && (
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={openGiveAssignmentModal}
              >
                Give Assignment
              </button>
            )}
          </div>
        </div>
        {error ? <div className="alert alert--error">{error}</div> : null}
        {notice ? <div className="alert alert--ok">{notice}</div> : null}
      </section>

      {canCreate && showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Give Assignment"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(5, 8, 22, 0.82)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
            padding: "16px",
          }}
        >
          <section
            className="card stack sc-enter"
            style={{ width: "100%", maxWidth: "540px", maxHeight: "90vh", overflowY: "auto" }}
          >
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h2 className="card__title" style={{ margin: 0 }}>
                Give Assignment
              </h2>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setShowCreateModal(false)}
              >
                Close
              </button>
            </div>
            <form className="stack" onSubmit={(e) => void handleCreateAssignment(e)}>
              <label className="sc-field">
                <span className="sc-field__label">Title</span>
                <input
                  className="input sc-input"
                  required
                  placeholder="e.g. Module 3 Graph Algorithms Problem Set"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </label>
              <div className="grid-2">
                <label className="sc-field">
                  <span className="sc-field__label">Subject</span>
                  <select
                    className="input sc-input"
                    value={subjectChoice}
                    onChange={(e) => setSubjectChoice(e.target.value)}
                  >
                    <option value="">Do not mention</option>
                    {classSubjectOptions.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    {teacherDefaultSubjectHint &&
                      !classSubjectOptions.some(
                        (opt) =>
                          opt.label.toLowerCase() === teacherDefaultSubjectHint.toLowerCase() ||
                          opt.label.toLowerCase().includes(teacherDefaultSubjectHint.toLowerCase()),
                      ) && (
                        <option value={`label:${teacherDefaultSubjectHint}`}>
                          {teacherDefaultSubjectHint}
                        </option>
                      )}
                  </select>
                </label>
                <label className="sc-field">
                  <span className="sc-field__label">Due Date &amp; Time</span>
                  <input
                    type="datetime-local"
                    className="input sc-input"
                    required
                    value={dueAt}
                    onChange={(e) => setDueAt(e.target.value)}
                  />
                </label>
              </div>
              <label className="sc-field">
                <span className="sc-field__label">Instructions (Optional)</span>
                <textarea
                  className="input sc-input"
                  rows={3}
                  placeholder="Topics, deliverables, or submission instructions..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn sc-btn-primary" disabled={creating}>
                  {creating ? "Sending…" : "Give Assignment"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      <section className="stack">
        {visibleAssignments.length === 0 ? (
          <div className="card">
            <p className="muted" style={{ margin: 0 }}>
              No assignments posted for your classes yet.
            </p>
          </div>
        ) : (
          visibleAssignments.map((item) => (
            <div key={item.id} className="card stack sc-hover-lift">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <div className="row" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: "1.05rem" }}>{item.title}</strong>
                  {item.className ? (
                    <span className="badge badge--ok">{item.className}</span>
                  ) : null}
                  {item.subjectCode || item.subjectName || item.subjectLabel ? (
                    <span className="badge">
                      {item.subjectCode ?? item.subjectName ?? item.subjectLabel}
                    </span>
                  ) : (
                    <span className="badge">Not mentioned</span>
                  )}
                  {item.mySubmission ? (
                    <span className="badge badge--ok">
                      {item.mySubmission.status === "graded"
                        ? `Graded: ${item.mySubmission.marks}/${item.maxMarks}`
                        : item.mySubmission.status.toUpperCase()}
                    </span>
                  ) : null}
                </div>
                <div className="row" style={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  {user.role === "teacher" && typeof item.totalStudents === "number" && (
                    <span
                      className="badge badge--ok"
                      title="Students completed out of total students in class"
                    >
                      {item.submissionCount} / {item.totalStudents} completed
                    </span>
                  )}
                  {canSubmit && (
                    <button
                      type="button"
                      className="btn sc-btn-primary"
                      onClick={() => {
                        setSubmittingTarget(item);
                        setSubmitContent(item.mySubmission?.content ?? "");
                        setSubmitUrl(item.mySubmission?.attachmentUrl ?? "");
                      }}
                    >
                      {item.mySubmission ? "Update Submission" : "Submit Work"}
                    </button>
                  )}
                  {canCreate && (
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => void openSubmissions(item)}
                    >
                      Submissions ({item.submissionCount})
                    </button>
                  )}
                  {(user.role === "admin" ||
                    item.createdById === user.id ||
                    user.role === "teacher") && (
                    <button
                      type="button"
                      className="btn btn--danger"
                      onClick={async () => {
                        const res = await deleteAssignment(item.id);
                        if (res.ok) {
                          setAssignments((prev) => prev.filter((a) => a.id !== item.id));
                          setNotice("Assignment removed.");
                        } else {
                          setError(res.error.message);
                        }
                      }}
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
              <div className="muted" style={{ fontSize: "0.86rem" }}>
                <strong>Due:</strong> {new Date(item.dueAt).toLocaleString()} ·{" "}
                <strong>Posted by:</strong> {item.createdByName ?? item.createdByRole ?? "Faculty"}
              </div>
              {item.description ? (
                <p style={{ margin: 0, fontSize: "0.9rem" }}>{item.description}</p>
              ) : null}
              {item.mySubmission?.feedback ? (
                <div className="alert alert--ok" style={{ fontSize: "0.86rem" }}>
                  <strong>Feedback:</strong> {item.mySubmission.feedback}
                </div>
              ) : null}
            </div>
          ))
        )}
      </section>

      {submittingTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(5, 8, 22, 0.82)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
            padding: "16px",
          }}
        >
          <form
            className="card stack sc-enter"
            style={{ width: "100%", maxWidth: "480px" }}
            onSubmit={(e) => void handleSubmitWork(e)}
          >
            <h3 className="card__title">Submit — {submittingTarget.title}</h3>
            <label className="sc-field">
              <span className="sc-field__label">Solution / Notes</span>
              <textarea
                className="input sc-input"
                rows={4}
                placeholder="Write your answer summary or notes..."
                value={submitContent}
                onChange={(e) => setSubmitContent(e.target.value)}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Attachment Link (Drive / GitHub / PDF URL)</span>
              <input
                type="url"
                className="input sc-input"
                placeholder="https://..."
                value={submitUrl}
                onChange={(e) => setSubmitUrl(e.target.value)}
              />
            </label>
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setSubmittingTarget(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn sc-btn-primary" disabled={submitBusy}>
                {submitBusy ? "Submitting…" : "Submit"}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {reviewingTarget ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(5, 8, 22, 0.82)",
            backdropFilter: "blur(8px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10000,
            padding: "16px",
          }}
        >
          <div
            className="card stack sc-enter"
            style={{ width: "100%", maxWidth: "620px", maxHeight: "82vh", overflowY: "auto" }}
          >
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="card__title" style={{ margin: 0 }}>
                Submissions — {reviewingTarget.title}
              </h3>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setReviewingTarget(null)}
              >
                Close
              </button>
            </div>
            {submissions.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No student submissions yet.
              </p>
            ) : (
              submissions.map((sub) => {
                const draft = gradeDrafts[sub.id] ?? { marks: "", feedback: "" };
                return (
                  <div key={sub.id} className="list-item stack" style={{ gap: "6px" }}>
                    <div className="row" style={{ justifyContent: "space-between" }}>
                      <strong>
                        {sub.studentName ?? sub.studentId}{" "}
                        <span className="muted">({sub.studentEmail ?? ""})</span>
                      </strong>
                      <span className="badge badge--ok">{sub.status.toUpperCase()}</span>
                    </div>
                    {sub.content ? <p style={{ margin: 0 }}>{sub.content}</p> : null}
                    {sub.attachmentUrl ? (
                      <a href={sub.attachmentUrl} target="_blank" rel="noreferrer">
                        Open Attachment
                      </a>
                    ) : null}
                    {canGrade && (
                      <div
                        className="row"
                        style={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}
                      >
                        <input
                          type="number"
                          min={0}
                          max={reviewingTarget.maxMarks}
                          placeholder={`Marks / ${reviewingTarget.maxMarks}`}
                          className="input sc-input"
                          style={{ width: "120px" }}
                          value={draft.marks}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, marks: e.target.value },
                            }))
                          }
                        />
                        <input
                          type="text"
                          placeholder="Feedback (optional)"
                          className="input sc-input"
                          style={{ flex: 1, minWidth: "160px" }}
                          value={draft.feedback}
                          onChange={(e) =>
                            setGradeDrafts((prev) => ({
                              ...prev,
                              [sub.id]: { ...draft, feedback: e.target.value },
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn sc-btn-primary"
                          onClick={() => void handleGradeSubmission(sub.id)}
                        >
                          Save Grade
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
