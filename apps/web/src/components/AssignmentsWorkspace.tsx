"use client";

import { ClipboardCheck, Inbox, Plus, Search, Sparkles } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AcademicCatalogPayload,
  AiAssistantDraftAssignment,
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
  uploadAssignmentAttachment,
} from "../lib/api";
import { openAiAssistant } from "./ai/AiAssistantModal";
import { LoadingScreen } from "./LoadingScreen";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";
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
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [teacherDefaultSubjectHint, setTeacherDefaultSubjectHint] = useState<string | null>(null);

  // In-place attachment viewer modal
  const [previewAttachmentTarget, setPreviewAttachmentTarget] = useState<AssignmentDto | null>(
    null,
  );
  const [previewAttachmentText, setPreviewAttachmentText] = useState<string | null>(null);

  // Student submit modal
  const [submittingTarget, setSubmittingTarget] = useState<AssignmentDto | null>(null);
  const [submitContent, setSubmitContent] = useState("");
  const [submitUrl, setSubmitUrl] = useState("");
  const [submitBusy, setSubmitBusy] = useState(false);

  // Search / filter state
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);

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
    const onRefresh = () => void loadAll();
    window.addEventListener("sc-workspace-refresh", onRefresh);
    return () => window.removeEventListener("sc-workspace-refresh", onRefresh);
  }, []);

  const activeClassId = initialClassId || classId || classes[0]?.id || "";
  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) ?? null,
    [classes, activeClassId],
  );

  const baseAssignments = useMemo(
    () => (initialClassId ? assignments.filter((a) => a.classId === initialClassId) : assignments),
    [assignments, initialClassId],
  );

  const visibleAssignments = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    if (!q) return baseAssignments;
    return baseAssignments.filter((item) => {
      const hay = [
        item.title,
        item.description ?? "",
        item.className ?? "",
        item.subjectCode ?? "",
        item.subjectName ?? "",
        item.subjectLabel ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [baseAssignments, deferredSearch]);

  // Build available subjects from the class's schedule subjects + matching branch catalog subjects
  const classSubjectOptions = useMemo<Array<{ value: string; label: string }>>(() => {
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
  }, [activeClass, branchId, subjects]);

  if (loading) return <LoadingScreen message="Taking a breath — loading your assignments…" />;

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
    if (!res.ok) {
      setCreating(false);
      setError(res.error.message);
      return;
    }

    let finalNotice = `Assignment "${res.data.assignment.title}" published.`;
    if (attachmentFile) {
      const attRes = await uploadAssignmentAttachment(res.data.assignment.id, attachmentFile);
      if (!attRes.ok) {
        finalNotice = `Assignment "${res.data.assignment.title}" published, but attachment failed: ${attRes.error.message}`;
      } else {
        finalNotice = `Assignment "${res.data.assignment.title}" published with attachment "${attachmentFile.name}".`;
      }
    }

    setCreating(false);
    setTitle("");
    setDescription("");
    setSubjectChoice("");
    setDueAt("");
    setAttachmentFile(null);
    setShowCreateModal(false);
    setNotice(finalNotice);
    await loadAll();
  }

  function handleOpenMakeWithAi() {
    openAiAssistant({
      mode: "assignment_builder",
      ...(activeClassId ? { classId: activeClassId } : {}),
      onApplyDraft: (draft: AiAssistantDraftAssignment) => {
        setTitle(draft.title);
        setDescription(draft.description);
        if (draft.dueAt) {
          const d = new Date(draft.dueAt);
          if (!Number.isNaN(d.getTime())) {
            const pad = (n: number) => String(n).padStart(2, "0");
            setDueAt(
              `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
            );
          }
        }
        if (draft.subjectLabel) {
          const norm = draft.subjectLabel.toLowerCase();
          const matched = classSubjectOptions.find(
            (opt) =>
              opt.label.toLowerCase() === norm ||
              opt.label.toLowerCase().includes(norm) ||
              norm.includes(opt.label.toLowerCase()),
          );
          setSubjectChoice(matched ? matched.value : `label:${draft.subjectLabel}`);
        }
        setShowCreateModal(true);
      },
    });
  }

  async function handleDownloadAssignmentAttachment(item: AssignmentDto) {
    setError(null);
    const url = `${apiBaseUrl()}/assignments/${item.id}/attachment?mode=attachment`;
    try {
      const resp = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!resp.ok) {
        setError(`Failed to download attachment (HTTP ${resp.status}).`);
        return;
      }
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = objUrl;
      a.download = item.attachmentName ?? "assignment-attachment";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 1000);
    } catch {
      setError("Unable to download attachment right now.");
    }
  }

  async function handlePreviewAssignmentAttachment(item: AssignmentDto) {
    setPreviewAttachmentTarget(item);
    setPreviewAttachmentText(null);
    const mime = item.attachmentMimeType ?? "";
    const name = (item.attachmentName ?? "").toLowerCase();
    if (
      mime.startsWith("text/") ||
      name.endsWith(".txt") ||
      name.endsWith(".md") ||
      name.endsWith(".csv")
    ) {
      try {
        const res = await fetch(`${apiBaseUrl()}/assignments/${item.id}/attachment?mode=inline`, {
          credentials: "include",
          cache: "no-store",
        });
        if (res.ok) {
          setPreviewAttachmentText(await res.text());
        }
      } catch {
        // Fallback inside dialog
      }
    }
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
        <div className="row flex-wrap items-center justify-between gap-2.5">
          <div>
            <h1 className="page-title m-0">Assignments</h1>
            <p className="muted m-0 mt-1 text-[0.88rem] leading-relaxed">
              {canCreate
                ? "Share assignments clearly and follow your class progress at a glance."
                : "Stay on top of due dates, read feedback, and turn in your work calmly."}
            </p>
          </div>
          <div className="row flex-wrap items-center gap-2">
            <span className="badge badge--ok">{baseAssignments.length} active</span>
            {canCreate && (
              <button
                type="button"
                className="btn sc-btn-primary inline-flex min-h-10 items-center justify-center gap-1.5"
                onClick={openGiveAssignmentModal}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Give Assignment</span>
              </button>
            )}
          </div>
        </div>
        {baseAssignments.length >= 2 && (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="muted pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 opacity-70"
            />
            <input
              type="search"
              className="input sc-input min-h-10 w-full !pl-10"
              aria-label="Search assignments"
              placeholder="Filter by title, subject, or class…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        )}
        {error ? (
          <div className="sc-alert sc-alert--error" role="alert">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="sc-alert sc-alert--success" role="status">
            {notice}
          </div>
        ) : null}
      </section>

      {canCreate && showCreateModal && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Give Assignment"
              className="sc-dialog-overlay fixed inset-0 z-[10000] flex items-center justify-center p-4"
            >
          <section className="card stack sc-enter max-h-[90vh] w-full max-w-[540px] overflow-y-auto">
            <div className="row flex-wrap items-center justify-between gap-2">
              <h2 className="card__title m-0">Give Assignment</h2>
              <div className="row flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn--secondary inline-flex min-h-10 items-center justify-center gap-1.5"
                  onClick={handleOpenMakeWithAi}
                >
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Make an assignment via AI</span>
                </button>
                <button
                  type="button"
                  className="btn btn--secondary inline-flex min-h-10 items-center justify-center"
                  onClick={() => setShowCreateModal(false)}
                >
                  Close
                </button>
              </div>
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
              <label className="sc-field">
                <span className="sc-field__label">Upload Assignment (Attachment · Optional)</span>
                <input
                  type="file"
                  className="input sc-input"
                  aria-label="Upload assignment attachment"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,.md,.csv,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setAttachmentFile(e.target.files?.[0] ?? null)}
                />
                {attachmentFile && (
                  <div className="row mt-1 items-center justify-between gap-2 text-xs">
                    <span className="badge badge--ok truncate">{attachmentFile.name}</span>
                    <button
                      type="button"
                      className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
                      onClick={() => setAttachmentFile(null)}
                    >
                      Remove
                    </button>
                  </div>
                )}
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
        </div>,
            document.body,
          )
        : null}

      <section className="stack">
        {baseAssignments.length === 0 ? (
          <div className="card stack sc-enter items-center px-6 py-10 text-center">
            <div
              aria-hidden="true"
              className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)]"
            >
              <ClipboardCheck className="h-7 w-7 opacity-85" />
            </div>
            <div className="stack gap-1">
              <strong className="text-[1.02rem]">
                {canCreate ? "Ready when you are" : "All caught up for now"}
              </strong>
              <p className="muted mx-auto m-0 max-w-[420px] text-[0.9rem] leading-relaxed">
                {canCreate
                  ? "No assignments posted for your classes yet. Create one manually or draft it with AI."
                  : "No assignments posted for your classes yet — enjoy the breathing room."}
              </p>
            </div>
          </div>
        ) : visibleAssignments.length === 0 ? (
          <div className="card stack sc-enter items-center px-6 py-8 text-center">
            <p className="muted m-0 text-[0.92rem]">
              No assignments match &ldquo;{searchQuery.trim()}&rdquo;.
            </p>
            <button
              type="button"
              className="btn btn--secondary inline-flex min-h-10 items-center justify-center px-4"
              onClick={() => setSearchQuery("")}
            >
              Clear filter
            </button>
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
              {item.hasAttachment && item.attachmentName ? (
                <div className="list-item row flex-wrap items-center justify-between gap-2 py-2 px-3 text-xs">
                  <span className="truncate font-semibold">Attachment: {item.attachmentName}</span>
                  <div className="row shrink-0 gap-1.5">
                    <button
                      type="button"
                      className="btn sc-btn-primary !min-h-7 !px-2.5 !py-0.5 text-xs"
                      onClick={() => void handlePreviewAssignmentAttachment(item)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="btn btn--secondary !min-h-7 !px-2.5 !py-0.5 text-xs"
                      onClick={() => void handleDownloadAssignmentAttachment(item)}
                    >
                      Download
                    </button>
                  </div>
                </div>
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

      {submittingTarget && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              className="sc-dialog-overlay fixed inset-0 z-[10000] flex items-center justify-center p-4"
            >
          <form
            className="card stack sc-enter w-full max-w-[480px]"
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
        </div>,
            document.body,
          )
        : null}

      {reviewingTarget && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              className="sc-dialog-overlay fixed inset-0 z-[10000] flex items-center justify-center p-4"
            >
          <div className="card stack sc-enter max-h-[82vh] w-full max-w-[620px] overflow-y-auto">
            <div className="row flex-wrap items-center justify-between gap-2">
              <h3 className="card__title m-0">Submissions — {reviewingTarget.title}</h3>
              <button
                type="button"
                className="btn btn--secondary inline-flex min-h-10 items-center justify-center"
                onClick={() => setReviewingTarget(null)}
              >
                Close
              </button>
            </div>
            {submissions.length === 0 ? (
              <div className="list-item stack items-center py-8 text-center">
                <Inbox aria-hidden="true" className="muted h-6 w-6 opacity-75" />
                <p className="muted m-0 text-[0.9rem]">
                  No student submissions just yet — they&apos;ll appear here as work comes in.
                </p>
              </div>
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
        </div>,
            document.body,
          )
        : null}

      {previewAttachmentTarget && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setPreviewAttachmentTarget(null);
              setPreviewAttachmentText(null);
            }
          }}
        >
          <DialogContent
            aria-label={previewAttachmentTarget.attachmentName ?? "Assignment Attachment"}
          >
            <div className="row items-center justify-between gap-2">
              <DialogTitle className="card__title m-0 truncate">
                {previewAttachmentTarget.attachmentName ?? "Assignment Attachment"}
              </DialogTitle>
              <div className="row shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                  onClick={() => void handleDownloadAssignmentAttachment(previewAttachmentTarget)}
                >
                  Download
                </button>
                <button
                  type="button"
                  className="btn btn--secondary !min-h-8 !px-2.5 !py-1 text-xs"
                  onClick={() => {
                    setPreviewAttachmentTarget(null);
                    setPreviewAttachmentText(null);
                  }}
                >
                  Close
                </button>
              </div>
            </div>
            <DialogDescription className="muted m-0 text-xs">
              {previewAttachmentTarget.title}
            </DialogDescription>
            {previewAttachmentTarget.attachmentMimeType?.startsWith("image/") ? (
              <img
                src={`${apiBaseUrl()}/assignments/${previewAttachmentTarget.id}/attachment?mode=inline`}
                alt={previewAttachmentTarget.attachmentName ?? "Assignment attachment"}
                className="max-h-[62vh] w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] object-contain"
              />
            ) : previewAttachmentText !== null ? (
              <pre className="max-h-[62vh] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-xs leading-relaxed text-[var(--text)]">
                {previewAttachmentText}
              </pre>
            ) : previewAttachmentTarget.attachmentMimeType === "application/pdf" ? (
              <iframe
                title={previewAttachmentTarget.attachmentName ?? "Assignment PDF"}
                sandbox=""
                referrerPolicy="no-referrer"
                src={`${apiBaseUrl()}/assignments/${previewAttachmentTarget.id}/attachment?mode=inline`}
                className="h-[62vh] w-full rounded-lg border border-[var(--border)] bg-white"
              />
            ) : (
              <div className="list-item stack gap-2 py-6 text-center">
                <strong>{previewAttachmentTarget.attachmentName}</strong>
                <p className="muted m-0 text-sm">Download this file to view it locally.</p>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
