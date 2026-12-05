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
  fetchCurrentUser,
  fetchFileReviewQueue,
  fetchLibraryResources,
  toggleBookmarkResource,
  updateResourceMetadata,
  uploadAcademicFile,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { DEMO_NOTES } from "../../lib/demo-data";

export default function NotesLibraryPage() {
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
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function refreshLibrary(queryText = search) {
    const trimmed = queryText.trim();
    if (!trimmed) {
      setResources([]);
      return;
    }
    setError(null);
    setSearching(true);
    try {
      const listRes = await fetchLibraryResources({ q: trimmed });
      if (listRes.ok) {
        setResources(listRes.data.resources);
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

      if (me.data.user.role === "hod" || me.data.user.role === "admin") {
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
    setUploading(true);
    try {
      const res = await uploadAcademicFile(selectedFile, user?.branchIds?.[0]);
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

  const hasQuery = search.trim().length > 0;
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
      </section>

      {user.role === "cr" || user.role === "teacher" ? (
        <section className="card stack">
          <h2 className="card__title">Upload Academic Resource</h2>
          <form className="row" onSubmit={handleUpload}>
            <input
              ref={fileInputRef}
              type="file"
              aria-label="Choose academic resource file"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              required
            />
            <button type="submit" className="btn" disabled={!selectedFile || uploading}>
              {uploading ? "Uploading…" : "Upload & Analyze"}
            </button>
          </form>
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
              {displayedList.map((item) => (
                <tr key={item.id}>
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
                          backgroundColor: `${item.colorHex ?? "#0d9488"}1a`,
                          color: item.colorHex ?? "#0d9488",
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
                      <button type="button" className="btn" onClick={() => setViewerResource(item)}>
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
                      {(user.role === "teacher" ||
                        user.role === "hod" ||
                        user.role === "admin") && (
                        <button
                          type="button"
                          className="btn btn--secondary"
                          onClick={() => {
                            setEditing(item);
                            setEditSubjectId(item.subjectId ?? "");
                            setEditModule(item.moduleName ?? "");
                            setEditCategory((item.category as DocumentCategory | null) ?? "notes");
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {(user.role === "hod" || user.role === "admin") && reviewQueue.length > 0 ? (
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
