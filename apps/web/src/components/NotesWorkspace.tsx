"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  DOCUMENT_CATEGORIES,
  type AuthenticatedUser,
  type DocumentCategory,
  type FileIngestionOutcomePayload,
  type FileRecordDto,
  type LibraryResourceDto,
  type SubjectDto,
} from "@smartcampus/contracts";
import {
  apiBaseUrl,
  authenticatedFileContentUrl,
  decideReviewFile,
  deleteLibraryResource,
  fetchCurrentUser,
  fetchFileReviewQueue,
  fetchLibraryResources,
  toggleBookmarkResource,
  updateResourceMetadata,
  uploadAcademicFile,
} from "../lib/api";
import { LoadingScreen } from "./LoadingScreen";
import { DEMO_NOTES } from "../lib/demo-data";

const SUBJECT_PALETTE = [
  { hex: "#2dd4bf", bg: "rgba(20, 184, 166, 0.14)", border: "rgba(94, 234, 212, 0.35)" }, // Teal
  { hex: "#38bdf8", bg: "rgba(56, 189, 248, 0.14)", border: "rgba(125, 211, 252, 0.35)" }, // Sky
  { hex: "#818cf8", bg: "rgba(129, 140, 248, 0.14)", border: "rgba(165, 180, 252, 0.35)" }, // Indigo
  { hex: "#c084fc", bg: "rgba(192, 132, 252, 0.14)", border: "rgba(216, 180, 254, 0.35)" }, // Violet
  { hex: "#fbbf24", bg: "rgba(251, 191, 36, 0.13)", border: "rgba(253, 224, 71, 0.32)" }, // Amber
  { hex: "#34d399", bg: "rgba(52, 211, 153, 0.14)", border: "rgba(110, 231, 183, 0.35)" }, // Emerald
  { hex: "#fb7185", bg: "rgba(251, 113, 133, 0.13)", border: "rgba(253, 164, 175, 0.32)" }, // Rose
] as const;

function getSubjectColor(subject?: string | null) {
  const key = (subject ?? "general").trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_PALETTE[hash % SUBJECT_PALETTE.length]!;
}

const BUILTIN_SEMESTERS = Array.from({ length: 12 }, (_, idx) => `Sem ${idx + 1}`);

export function NotesWorkspace({
  initialBranchId,
}: {
  readonly initialBranchId?: string;
} = {}) {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [hasProfile, setHasProfile] = useState(true);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showWhyTooltip, setShowWhyTooltip] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [subjects, setSubjects] = useState<SubjectDto[]>([]);
  const [resources, setResources] = useState<readonly LibraryResourceDto[]>([]);
  const [reviewQueue, setReviewQueue] = useState<FileRecordDto[]>([]);
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const [viewerResource, setViewerResource] = useState<LibraryResourceDto | null>(null);
  const [editing, setEditing] = useState<LibraryResourceDto | null>(null);
  const [editModule, setEditModule] = useState("");
  const [editCategory, setEditCategory] = useState<DocumentCategory>("notes");
  const [editSubjectId, setEditSubjectId] = useState("");
  const [uploadOutcome, setUploadOutcome] = useState<FileIngestionOutcomePayload | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [noteFolderName, setNoteFolderName] = useState("");
  const [noteSubject, setNoteSubject] = useState("");
  const [noteSubjectCode, setNoteSubjectCode] = useState("");
  const [noteModule, setNoteModule] = useState("");
  const [noteDept, setNoteDept] = useState("AIML");
  const [noteSem, setNoteSem] = useState("Sem 3");
  const [noteCustomSem, setNoteCustomSem] = useState("13");
  const [noteYear, setNoteYear] = useState("2026");
  const [browseCollege, setBrowseCollege] = useState("SmartCampus Institute of Technology");
  const [browseYear, setBrowseYear] = useState("2026");
  const [browseDept, setBrowseDept] = useState("AIML");
  const [browseSem, setBrowseSem] = useState("Sem 3");
  const [browseCustomSem, setBrowseCustomSem] = useState("13");
  const resolvedNoteSem =
    noteSem === "__custom__"
      ? `Sem ${Math.max(1, Number.parseInt(noteCustomSem || "1", 10) || 1)}`
      : noteSem;
  const resolvedBrowseSem =
    browseSem === "__custom__"
      ? `Sem ${Math.max(1, Number.parseInt(browseCustomSem || "1", 10) || 1)}`
      : browseSem;
  const [browseSubject, setBrowseSubject] = useState("");
  const [browseTriggered, setBrowseTriggered] = useState(false);
  const [localUploadNotice, setLocalUploadNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  function loadLocalNotes(): LibraryResourceDto[] {
    if (typeof window === "undefined") return [];
    try {
      const raw = window.localStorage.getItem("sc_preview_notes");
      if (raw) return JSON.parse(raw) as LibraryResourceDto[];
    } catch {
      // Ignore storage errors
    }
    return [];
  }

  function saveLocalNote(item: LibraryResourceDto): void {
    if (typeof window === "undefined") return;
    try {
      const existing = loadLocalNotes();
      window.localStorage.setItem("sc_preview_notes", JSON.stringify([item, ...existing]));
    } catch {
      // Ignore storage errors
    }
  }

  async function handleRemoveNote(id: string): Promise<void> {
    setError(null);
    if (id.startsWith("local-note-")) {
      if (typeof window !== "undefined") {
        try {
          const existing = loadLocalNotes().filter((n) => n.id !== id);
          window.localStorage.setItem("sc_preview_notes", JSON.stringify(existing));
        } catch {
          // Ignore storage errors
        }
      }
      setResources((prev) => prev.filter((item) => item.id !== id));
      setLocalUploadNotice("Removed note from library.");
      return;
    }

    const res = await deleteLibraryResource(id);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setResources((prev) => prev.filter((item) => item.id !== id));
    setLocalUploadNotice("Note permanently removed from library.");
  }

  async function refreshLibrary(queryText = search) {
    const trimmed = queryText.trim();
    if (!trimmed) {
      setResources([]);
      return;
    }
    setError(null);
    setSearching(true);
    try {
      const qLower = trimmed.toLowerCase();
      const localMatches = loadLocalNotes().filter(
        (n) =>
          (n.generatedName ?? "").toLowerCase().includes(qLower) ||
          n.originalName.toLowerCase().includes(qLower) ||
          (n.subjectName ?? "").toLowerCase().includes(qLower) ||
          (n.subjectCode ?? "").toLowerCase().includes(qLower) ||
          (n.moduleName ?? "").toLowerCase().includes(qLower) ||
          (n.summary ?? "").toLowerCase().includes(qLower),
      );
      const listRes = await fetchLibraryResources({ q: trimmed });
      if (listRes.ok) {
        setResources([...localMatches, ...listRes.data.resources]);
      } else if (user?.id.startsWith("preview-") || localMatches.length > 0) {
        const demoMatches: LibraryResourceDto[] = DEMO_NOTES.filter(
          (d) =>
            d.title.toLowerCase().includes(qLower) ||
            d.subject.toLowerCase().includes(qLower) ||
            d.summary.toLowerCase().includes(qLower),
        ).map((d) => ({
          id: d.id,
          originalName: `${d.title}.pdf`,
          generatedName: d.title,
          mimeType: "application/pdf",
          sizeBytes: 245760,
          branchId: "AIML",
          semesterId: "Sem 3 (2026)",
          subjectId: d.subject,
          moduleName: d.category,
          category: "notes",
          version: 1,
          status: "accepted",
          sha256: "demo",
          rejectionReason: null,
          parentFileId: null,
          uploadedByName: "Faculty",
          summary: d.summary,
          isBookmarked: false,
          subjectName: d.subject,
          subjectCode: "CS",
          colorHex: "#0d9488",
          createdAt: new Date().toISOString(),
        }));
        setResources([...localMatches, ...demoMatches]);
      } else {
        setError(listRes.error.message);
      }
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    async function init() {
      const me = await fetchCurrentUser();
      if (!me.ok) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(me.data.user);

      const [subRes, regRes] = await Promise.all([
        fetch(`${apiBaseUrl()}/academic/subjects`, { credentials: "include", cache: "no-store" })
          .then((r) => r.json())
          .catch(() => ({ ok: false })),
        fetch(`${apiBaseUrl()}/students/registration-status`, {
          credentials: "include",
          cache: "no-store",
        })
          .then((r) => r.json())
          .catch(() => ({ ok: false })),
      ]);
      const regProfile = regRes?.ok ? regRes.data?.profile : null;
      const profileComplete =
        (me.data.user.branchIds?.length ?? 0) > 0 ||
        Boolean(regProfile?.collegeId && regProfile?.branchId);
      setHasProfile(profileComplete);

      if (subRes?.ok && Array.isArray(subRes.data?.subjects)) {
        setSubjects(subRes.data.subjects as SubjectDto[]);
      }

      if (me.data.user.role === "admin") {
        const rq = await fetchFileReviewQueue();
        if (rq.ok) setReviewQueue(rq.data.files);
      }

      setLoading(false);
    }
    void init();
  }, []);

  useEffect(() => {
    if (!user) return;
    const trimmed = search.trim();
    if (!trimmed) {
      setResources([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void refreshLibrary(trimmed);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [search, user]);

  async function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    await refreshLibrary(search);
  }

  async function performUpload() {
    if (!selectedFile) return;
    setError(null);
    setUploadOutcome(null);
    setLocalUploadNotice(null);
    setUploading(true);
    try {
      const displayTitle = noteFolderName.trim() || selectedFile.name;
      if (user?.id.startsWith("preview-")) {
        const localItem: LibraryResourceDto = {
          id: `local-note-${Date.now()}`,
          originalName: selectedFile.name,
          generatedName: displayTitle,
          mimeType: selectedFile.type || "application/pdf",
          sizeBytes: selectedFile.size,
          branchId: noteDept,
          semesterId: `${resolvedNoteSem} (${noteYear})`,
          subjectId: noteSubjectCode.trim() || "SUBJ",
          moduleName: noteModule.trim() || "Module 1",
          category: "notes",
          version: 1,
          status: "accepted",
          sha256: "local",
          rejectionReason: null,
          parentFileId: null,
          uploadedByName: user.name,
          summary: `${noteDept} · ${resolvedNoteSem} · ${noteYear}${noteModule ? ` · ${noteModule}` : ""}`,
          isBookmarked: false,
          subjectName: noteSubject.trim() || "General",
          subjectCode: noteSubjectCode.trim() || "CS",
          colorHex: "#0d9488",
          createdAt: new Date().toISOString(),
        };
        saveLocalNote(localItem);
        setLocalUploadNotice(
          `Saved "${displayTitle}" (${noteSubject || "Subject"} · ${noteSubjectCode || "Code"}) into ${noteDept} · ${resolvedNoteSem} · ${noteYear}.`,
        );
        setSelectedFile(null);
        setNoteFolderName("");
        setNoteModule("");
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (search.trim()) {
          await refreshLibrary(search);
        }
        return;
      }

      const res = await uploadAcademicFile(selectedFile, initialBranchId ?? user?.branchIds?.[0]);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setUploadOutcome(res.data);
      setSelectedFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      if (search.trim()) {
        await refreshLibrary(search);
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleUpload(event: FormEvent) {
    event.preventDefault();
    if (!selectedFile) return;
    if (!hasProfile) {
      setShowWhyTooltip(false);
      setShowProfileModal(true);
      return;
    }
    await performUpload();
  }

  async function handleBookmark(item: LibraryResourceDto) {
    const res = await toggleBookmarkResource(item.id, !item.isBookmarked);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await refreshLibrary(search);
  }

  async function handleSaveCorrection(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const res = await updateResourceMetadata(editing.id, {
      ...(editSubjectId ? { subjectId: editSubjectId } : {}),
      moduleName: editModule || null,
      category: editCategory,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setEditing(null);
    await refreshLibrary(search);
  }

  async function handleReviewDecision(fileId: string, decision: "accept" | "reject") {
    const fallbackSubjectId = subjects[0]?.id;
    const res = await decideReviewFile(fileId, {
      decision,
      ...(decision === "accept" && fallbackSubjectId ? { subjectId: fallbackSubjectId } : {}),
      ...(decision === "reject" ? { reason: "Rejected during academic review" } : {}),
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    const rq = await fetchFileReviewQueue();
    if (rq.ok) setReviewQueue(rq.data.files);
    await refreshLibrary(search);
  }

  if (loading) {
    return <LoadingScreen message="Loading academic library…" />;
  }

  if (!user) {
    return (
      <div className="stack">
        <section className="card sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h1 className="card__title" style={{ margin: 0 }}>
                AI Notes Library <span className="badge badge--pending">Demo Preview</span>
              </h1>
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                Sign in to access your branch&apos;s notes and PDF viewer.
              </p>
            </div>
          </div>
        </section>
        <section className="card stack sc-enter sc-enter--d1 sc-folder-stack sc-hover-lift">
          {DEMO_NOTES.map((n) => (
            <div key={n.id} className="list-item">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <strong>{n.title}</strong>
                <span className="badge badge--ok">{n.category}</span>
              </div>
              <div className="muted" style={{ fontSize: "0.84rem" }}>
                {n.subject} — {n.summary}
              </div>
            </div>
          ))}
        </section>
      </div>
    );
  }

  const hasQuery = search.trim().length > 0 || browseTriggered;
  const displayedList = hasQuery ? resources : [];

  return (
    <div className="stack">
      {error ? <p className="error-text">{error}</p> : null}

      <section className="card stack">
        <h1 className="card__title">Academic Notes &amp; Resources</h1>
        <form className="row" onSubmit={handleSearchSubmit}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes by subject, module, filename, or summary"
            aria-label="Search resources"
            style={{ flex: 1 }}
          />
        </form>
        <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
          Scoped automatically to your university, college, branch, semester, and class.
        </p>

        <div className="grid-2" style={{ marginTop: "0.35rem" }}>
          <input
            type="text"
            className="input sc-input"
            aria-label="College"
            placeholder="College name"
            value={browseCollege}
            onChange={(e) => setBrowseCollege(e.target.value)}
          />
          <div className="grid-3">
            <select
              className="input sc-input"
              aria-label="Year"
              value={browseYear}
              onChange={(e) => setBrowseYear(e.target.value)}
            >
              {["2024", "2025", "2026", "2027", "2028"].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              className="input sc-input"
              aria-label="Department"
              value={browseDept}
              onChange={(e) => setBrowseDept(e.target.value)}
            >
              {["AIML", "DSA", "CSE", "ECE", "EEE", "MECH", "CIVIL"].map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              className="input sc-input"
              aria-label="Semester"
              value={browseSem}
              onChange={(e) => setBrowseSem(e.target.value)}
            >
              {BUILTIN_SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="__custom__">Custom…</option>
            </select>
          </div>
          {browseSem === "__custom__" && (
            <input
              type="number"
              min={1}
              max={99}
              step={1}
              className="input sc-input"
              aria-label="Custom browse semester number"
              placeholder="Enter custom semester number (e.g. 13)"
              value={browseCustomSem}
              onChange={(e) => setBrowseCustomSem(e.target.value)}
            />
          )}
          <input
            type="text"
            className="input sc-input"
            aria-label="Subject name"
            placeholder="Subject name (optional, e.g. Machine Learning)"
            value={browseSubject}
            onChange={(e) => setBrowseSubject(e.target.value)}
          />
          <div className="row" style={{ justifyContent: "flex-end", alignItems: "center" }}>
            <button
              type="button"
              className="btn sc-btn-primary"
              onClick={async () => {
                setBrowseTriggered(true);
                setSearching(true);
                setError(null);
                try {
                  const res = await fetchLibraryResources({
                    ...(browseSubject.trim() ? { q: browseSubject.trim() } : {}),
                    ...(initialBranchId ? { branchId: initialBranchId } : {}),
                  });
                  const localMatches = loadLocalNotes().filter((n) => {
                    const deptMatch = !n.branchId || n.branchId === browseDept;
                    const semMatch =
                      !n.semesterId ||
                      (n.semesterId.includes(resolvedBrowseSem) &&
                        n.semesterId.includes(browseYear));
                    const subjMatch =
                      !browseSubject.trim() ||
                      (n.subjectName ?? "")
                        .toLowerCase()
                        .includes(browseSubject.trim().toLowerCase()) ||
                      (n.generatedName ?? "")
                        .toLowerCase()
                        .includes(browseSubject.trim().toLowerCase());
                    return deptMatch && semMatch && subjMatch;
                  });
                  if (res.ok) {
                    const remoteIds = new Set(res.data.resources.map((r) => r.id));
                    setResources([
                      ...localMatches.filter((n) => !remoteIds.has(n.id)),
                      ...res.data.resources,
                    ]);
                  } else {
                    setResources(localMatches);
                  }
                } finally {
                  setSearching(false);
                }
              }}
            >
              Browse Modules
            </button>
          </div>
        </div>
      </section>

      {user.role === "cr" || user.role === "teacher" ? (
        <section className="card stack">
          <h2 className="card__title" style={{ margin: 0 }}>
            Add Notes · Upload Academic Resource ({user.role.toUpperCase()})
          </h2>
          <form className="stack" onSubmit={handleUpload}>
            <div className="grid-2">
              <label className="sc-field">
                <span className="sc-field__label">Select File (from Desktop / Device)</span>
                <div
                  className="row"
                  style={{ alignItems: "center", gap: "0.65rem", flexWrap: "wrap" }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    aria-label="Choose academic resource file"
                    style={{ display: "none" }}
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null;
                      setSelectedFile(f);
                      if (f && !noteFolderName) {
                        setNoteFolderName(f.name.replace(/\.[^.]+$/, ""));
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="btn"
                    style={{
                      background: "linear-gradient(135deg, #14b8a6, #0ea5e9)",
                      color: "#ffffff",
                      border: "none",
                      fontWeight: 600,
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Choose File
                  </button>
                  <span className="badge badge--ok" style={{ fontSize: "0.8rem" }}>
                    {selectedFile ? selectedFile.name : "No file selected"}
                  </span>
                </div>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Folder / Rename File</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. Unit 2 - Decision Trees Notes"
                  value={noteFolderName}
                  onChange={(e) => setNoteFolderName(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Subject Name</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. Machine Learning"
                  value={noteSubject}
                  onChange={(e) => setNoteSubject(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Subject Code / USN</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. 21AI301"
                  value={noteSubjectCode}
                  onChange={(e) => setNoteSubjectCode(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Module Name</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. Module 2"
                  value={noteModule}
                  onChange={(e) => setNoteModule(e.target.value)}
                />
              </label>
              <div className="grid-3">
                <label className="sc-field">
                  <span className="sc-field__label">Department</span>
                  <select
                    className="input sc-input"
                    value={noteDept}
                    onChange={(e) => setNoteDept(e.target.value)}
                  >
                    {["AIML", "DSA", "CSE", "ECE", "EEE", "MECH", "CIVIL"].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sc-field">
                  <span className="sc-field__label">Semester</span>
                  <select
                    className="input sc-input"
                    value={noteSem}
                    onChange={(e) => setNoteSem(e.target.value)}
                  >
                    {BUILTIN_SEMESTERS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="__custom__">Custom…</option>
                  </select>
                  {noteSem === "__custom__" && (
                    <input
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      className="input sc-input"
                      aria-label="Custom upload semester number"
                      placeholder="Custom sem #"
                      value={noteCustomSem}
                      onChange={(e) => setNoteCustomSem(e.target.value)}
                    />
                  )}
                </label>
                <label className="sc-field">
                  <span className="sc-field__label">Year</span>
                  <select
                    className="input sc-input"
                    value={noteYear}
                    onChange={(e) => setNoteYear(e.target.value)}
                  >
                    {["2024", "2025", "2026", "2027", "2028"].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="submit"
                className="btn sc-btn-primary"
                disabled={!selectedFile || uploading}
              >
                {uploading ? "Sending…" : "Send & Store Notes"}
              </button>
            </div>
          </form>
          {localUploadNotice ? (
            <div className="sc-alert sc-alert--success">{localUploadNotice}</div>
          ) : null}
          {uploadOutcome ? (
            <div className="muted">
              Outcome: <strong>{uploadOutcome.outcome}</strong> — {uploadOutcome.message} (
              {uploadOutcome.file.generatedName ?? uploadOutcome.file.originalName})
            </div>
          ) : null}
        </section>
      ) : null}

      {viewerResource ? (
        <section className="card stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>{viewerResource.generatedName ?? viewerResource.originalName}</strong>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setViewerResource(null)}
            >
              Close Viewer
            </button>
          </div>
          <iframe
            title={viewerResource.generatedName ?? viewerResource.originalName}
            src={authenticatedFileContentUrl(viewerResource.id)}
            style={{ width: "100%", height: "34rem", border: "1px solid var(--border)" }}
          />
        </section>
      ) : null}

      {editing ? (
        <section className="card stack">
          <h2 className="card__title">
            Correct Classification: {editing.generatedName ?? editing.originalName}
          </h2>
          <form className="form" onSubmit={handleSaveCorrection}>
            <div className="field">
              <label htmlFor="edit-subject">Subject</label>
              <select
                id="edit-subject"
                value={editSubjectId}
                onChange={(e) => setEditSubjectId(e.target.value)}
              >
                <option value="">Unchanged</option>
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="edit-module">Module</label>
              <input
                id="edit-module"
                value={editModule}
                onChange={(e) => setEditModule(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="edit-cat">Category</label>
              <select
                id="edit-cat"
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value as DocumentCategory)}
              >
                {DOCUMENT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="row">
              <button type="submit" className="btn">
                Save Changes
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <section className="card stack">
        {!hasQuery ? (
          <p className="muted">Type a keyword above to search notes for your class.</p>
        ) : searching && displayedList.length === 0 ? (
          <p className="muted">Searching notes for your class…</p>
        ) : displayedList.length === 0 ? (
          <p className="muted">No accepted resources match your search.</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Resource</th>
                <th>Subject &amp; Module</th>
                <th>Uploaded By</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {displayedList.map((item) => {
                const subjColor = getSubjectColor(
                  item.subjectName ?? item.generatedName ?? item.originalName,
                );
                return (
                  <tr
                    key={item.id}
                    style={{
                      backgroundColor: subjColor.bg,
                      boxShadow: `inset 3px 0 0 ${subjColor.hex}`,
                    }}
                  >
                    <td>
                      <div>
                        <strong>{item.generatedName ?? item.originalName}</strong>{" "}
                        <span className="badge badge--ok">v{item.version}</span>
                      </div>
                      <div className="muted">
                        Original: {item.originalName} · {item.category ?? "notes"}
                      </div>
                    </td>
                    <td>
                      {item.subjectName ? (
                        <span
                          className="badge"
                          style={{
                            backgroundColor: subjColor.bg,
                            border: `1px solid ${subjColor.border}`,
                            color: subjColor.hex,
                          }}
                        >
                          {item.subjectName}
                        </span>
                      ) : (
                        "—"
                      )}
                      <div className="muted">{item.moduleName ?? ""}</div>
                    </td>
                    <td>
                      <div>{item.uploadedByName}</div>
                      <div className="muted">{new Date(item.createdAt).toLocaleDateString()}</div>
                    </td>
                    <td>
                      <div className="row">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setViewerResource(item)}
                        >
                          View
                        </button>
                        <button
                          type="button"
                          className="btn btn--secondary"
                          onClick={() => handleBookmark(item)}
                        >
                          <span
                            className={`sc-bookmark-burst ${item.isBookmarked ? "is-bookmarked" : ""}`}
                          >
                            {item.isBookmarked ? "★ Bookmarked" : "☆ Bookmark"}
                          </span>
                        </button>
                        {(user.role === "teacher" || user.role === "admin") && (
                          <button
                            type="button"
                            className="btn btn--secondary"
                            onClick={() => {
                              setEditing(item);
                              setEditSubjectId(item.subjectId ?? "");
                              setEditModule(item.moduleName ?? "");
                              setEditCategory(
                                (item.category as DocumentCategory | null) ?? "notes",
                              );
                            }}
                          >
                            Edit
                          </button>
                        )}
                        {(user.role === "cr" ||
                          user.role === "teacher" ||
                          user.role === "admin") && (
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={() => handleRemoveNote(item.id)}
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {user.role === "admin" && reviewQueue.length > 0 ? (
        <section className="card stack">
          <h2 className="card__title">Uncertain Uploads (Review Queue)</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Filename</th>
                <th>Predicted</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {reviewQueue.map((item) => (
                <tr key={item.id}>
                  <td>{item.generatedName ?? item.originalName}</td>
                  <td>
                    {item.category ?? "notes"} · {item.moduleName ?? "Unresolved"}
                  </td>
                  <td>
                    <div className="row">
                      <button
                        type="button"
                        className="btn"
                        onClick={() => handleReviewDecision(item.id, "accept")}
                      >
                        Accept
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger"
                        onClick={() => handleReviewDecision(item.id, "reject")}
                      >
                        Reject
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      {showProfileModal ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.58)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "16px",
          }}
        >
          <div
            className="card stack"
            style={{
              width: "100%",
              maxWidth: "430px",
              position: "relative",
              padding: "24px",
              boxShadow: "0 20px 50px rgba(0, 0, 0, 0.3)",
            }}
          >
            <div style={{ position: "absolute", top: "14px", right: "14px" }}>
              <button
                type="button"
                onClick={() => setShowWhyTooltip((prev) => !prev)}
                title="Why we ask for your college, branch, and semester"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  background: "transparent",
                  border: "none",
                  color: "var(--muted, #64748b)",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <span>Why</span>
                <span
                  style={{
                    width: "16px",
                    height: "16px",
                    borderRadius: "999px",
                    border: "1.5px solid currentColor",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "10px",
                    lineHeight: 1,
                  }}
                >
                  ?
                </span>
              </button>
            </div>

            <h3 className="card__title" style={{ marginTop: "4px" }}>
              Please complete your profile
            </h3>
            <p className="muted" style={{ margin: 0, fontSize: "14px" }}>
              Your college, branch, and semester details were not found in your profile yet.
            </p>

            {showWhyTooltip ? (
              <div
                style={{
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: "rgba(99, 102, 241, 0.1)",
                  fontSize: "13px",
                }}
              >
                Adding your college, branch, and semester helps SmartCampus AI route your PDF to the
                right subject and semester automatically. You can still skip and upload directly —
                we will analyze the filename and up to 10 pages.
              </div>
            ) : null}

            <div
              className="row"
              style={{ justifyContent: "flex-end", gap: "10px", marginTop: "8px" }}
            >
              <button
                type="button"
                className="btn"
                disabled={uploading}
                onClick={async () => {
                  setShowProfileModal(false);
                  await performUpload();
                }}
              >
                {uploading ? "Analyzing..." : "Skip"}
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => {
                  setShowProfileModal(false);
                  router.push("/onboarding");
                }}
              >
                Continue to profile
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
