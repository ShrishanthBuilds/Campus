"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { BookOpen, LogIn, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  DOCUMENT_CATEGORIES,
  type AuthenticatedUser,
  type ClassRoomDto,
  type DocumentCategory,
  type FileIngestionOutcomePayload,
  type LibraryResourceDto,
} from "@smartcampus/contracts";
import {
  apiBaseUrl,
  deleteLibraryResource,
  fetchClasses,
  fetchClassNotesCapabilities,
  fetchCurrentUser,
  fetchLibraryResources,
  fetchSignedFileUrl,
  toggleBookmarkResource,
  uploadAcademicFile,
} from "../lib/api";
import { LoadingScreen } from "./LoadingScreen";
import { NotesMindMap } from "./notes/NotesMindMap";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

export function NotesWorkspace({
  initialClassId,
  initialClassName,
}: {
  readonly initialClassId?: string;
  readonly initialClassName?: string;
  readonly initialBranchId?: string;
} = {}) {
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [classes, setClasses] = useState<readonly ClassRoomDto[]>([]);
  const [activeClassId, setActiveClassId] = useState<string>(initialClassId ?? "");
  const [canUpload, setCanUpload] = useState(false);

  const [resources, setResources] = useState<readonly LibraryResourceDto[]>([]);
  const [loadingNotes, setLoadingNotes] = useState(false);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [noteTitle, setNoteTitle] = useState("");
  const [noteModule, setNoteModule] = useState("");
  const [noteCategory, setNoteCategory] = useState<DocumentCategory>("notes");
  const [uploading, setUploading] = useState(false);
  const [uploadOutcome, setUploadOutcome] = useState<FileIngestionOutcomePayload | null>(null);

  const [viewerResource, setViewerResource] = useState<LibraryResourceDto | null>(null);
  const [viewerSignedUrl, setViewerSignedUrl] = useState<string | null>(null);
  const [viewerTextContent, setViewerTextContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeClass = useMemo(
    () => classes.find((c) => c.id === activeClassId) ?? null,
    [classes, activeClassId],
  );
  const displayClassName = activeClass?.name ?? initialClassName ?? "Your Class";

  // `/` keyboard shortcut focuses class notes search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (initialClassId) {
      setActiveClassId(initialClassId);
    }
  }, [initialClassId]);

  useEffect(() => {
    let mounted = true;
    async function init() {
      const me = await fetchCurrentUser();
      if (!mounted) return;
      if (!me.ok) {
        setUser(null);
        setLoading(false);
        return;
      }
      setUser(me.data.user);

      const clsRes = await fetchClasses();
      if (!mounted) return;
      if (clsRes.ok && Array.isArray(clsRes.data.classes)) {
        setClasses(clsRes.data.classes);
        if (!initialClassId && clsRes.data.classes.length > 0) {
          setActiveClassId((prev) => prev || clsRes.data.classes[0]!.id);
        }
      }
      setLoading(false);
    }
    void init();
    return () => {
      mounted = false;
    };
  }, [initialClassId]);

  // Check upload permission from backend for the selected class (fail-closed)
  useEffect(() => {
    let active = true;
    async function checkCap() {
      if (!user) {
        setCanUpload(false);
        return;
      }
      if (!activeClassId) {
        setCanUpload(user.role === "teacher" || user.role === "cr" || user.role === "admin");
        return;
      }
      const cap = await fetchClassNotesCapabilities(activeClassId);
      if (!active) return;
      if (cap.ok) {
        setCanUpload(cap.data.canUpload);
        return;
      }
      const matched = classes.find((c) => c.id === activeClassId);
      if (matched) {
        const allowStudents = matched.permissions?.whoCanPostResources === "everyone";
        const allowCr = matched.permissions?.whoCanPostResources !== "teachers_only";
        setCanUpload(
          user.role === "admin" ||
            matched.isTeacherInClass ||
            (matched.isCrInClass && allowCr) ||
            allowStudents,
        );
      } else {
        setCanUpload(false);
      }
    }
    void checkCap();
    return () => {
      active = false;
    };
  }, [user, activeClassId, classes]);

  const loadClassNotes = useCallback(
    async (targetClassId: string, keyword: string) => {
      if (!user) return;
      setLoadingNotes(true);
      setError(null);
      const res = await fetchLibraryResources({
        ...(targetClassId ? { classId: targetClassId } : {}),
        ...(keyword.trim() ? { q: keyword.trim() } : {}),
        limit: 150,
      });
      setLoadingNotes(false);
      if (res.ok) {
        setResources(res.data.resources);
      } else {
        setError(res.error.message);
      }
    },
    [user],
  );

  useEffect(() => {
    if (!user) return;
    if (!activeClassId && classes.length > 0) return;
    void loadClassNotes(activeClassId, deferredSearch);
  }, [user, activeClassId, classes.length, deferredSearch, loadClassNotes]);

  async function handleUploadSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile || !canUpload) return;
    setUploading(true);
    setError(null);
    setNotice(null);

    const res = await uploadAcademicFile(selectedFile, activeClass?.branchId ?? undefined, {
      ...(activeClassId ? { classId: activeClassId } : {}),
      ...(noteModule.trim() ? { moduleName: noteModule.trim() } : {}),
      ...(noteTitle.trim() ? { generatedName: noteTitle.trim() } : {}),
      category: noteCategory,
    });
    setUploading(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }

    setUploadOutcome(res.data);
    setSelectedFile(null);
    setNoteTitle("");
    setNoteModule("");
    setUploadOpen(false);
    setNotice(
      res.data.outcome === "accepted"
        ? `Uploaded "${res.data.file.generatedName ?? res.data.file.originalName}" to ${displayClassName}.`
        : res.data.message,
    );
    await loadClassNotes(activeClassId, deferredSearch);
  }

  async function handleOpenPreview(item: LibraryResourceDto) {
    setViewerResource(item);
    setViewerSignedUrl(null);
    setViewerTextContent(null);
    const signed = await fetchSignedFileUrl(item.id, "inline");
    const url = signed.ok
      ? `${apiBaseUrl()}${signed.data.url}`
      : `${apiBaseUrl()}/files/${item.id}/content`;
    setViewerSignedUrl(url);

    if (
      item.mimeType.startsWith("text/") ||
      item.originalName.endsWith(".md") ||
      item.originalName.endsWith(".txt") ||
      item.originalName.endsWith(".csv")
    ) {
      try {
        const res = await fetch(url, { credentials: "include", cache: "no-store" });
        if (res.ok) {
          const text = await res.text();
          setViewerTextContent(text);
        }
      } catch {
        // Ignore text fetch failure; modal falls back gracefully
      }
    }
  }

  async function handleDownload(item: LibraryResourceDto) {
    setError(null);
    const signed = await fetchSignedFileUrl(item.id, "attachment");
    if (!signed.ok) {
      setError(signed.error.message);
      return;
    }
    const targetUrl = `${apiBaseUrl()}${signed.data.url}`;
    try {
      const resp = await fetch(targetUrl, { credentials: "include", cache: "no-store" });
      if (!resp.ok) {
        setError(`Failed to download "${item.originalName}" (HTTP ${resp.status}).`);
        return;
      }
      const blob = await resp.blob();
      if (typeof URL.createObjectURL === "function") {
        const objectUrl = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = objectUrl;
        anchor.download = item.originalName;
        anchor.rel = "noopener noreferrer";
        anchor.style.display = "none";
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
        return;
      }
    } catch {
      // Fallback below uses hidden iframe so the user stays on /notes without navigation
    }
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = targetUrl;
    document.body.appendChild(iframe);
    setTimeout(() => iframe.remove(), 3000);
  }

  async function handleToggleBookmark(item: LibraryResourceDto) {
    const nextState = !item.isBookmarked;
    // Optimistic update
    setResources((prev) =>
      prev.map((r) => (r.id === item.id ? { ...r, isBookmarked: nextState } : r)),
    );
    const res = await toggleBookmarkResource(item.id, nextState);
    if (!res.ok) {
      // Rollback on failure
      setResources((prev) =>
        prev.map((r) => (r.id === item.id ? { ...r, isBookmarked: !nextState } : r)),
      );
      setError(res.error.message);
    }
  }

  async function handleDelete(item: LibraryResourceDto) {
    const res = await deleteLibraryResource(item.id);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setResources((prev) => prev.filter((r) => r.id !== item.id));
    if (viewerResource?.id === item.id) {
      setViewerResource(null);
    }
    setNotice(`Removed "${item.generatedName ?? item.originalName}".`);
  }

  if (loading) return <LoadingScreen message="Loading class notes..." />;

  if (!user) {
    return (
      <section className="card stack sc-enter items-center px-6 py-9 text-center">
        <div
          aria-hidden="true"
          className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)]"
        >
          <BookOpen className="h-6 w-6 opacity-85" />
        </div>
        <h1 className="page-title m-0 text-[1.3rem] font-bold tracking-[-0.015em]">
          Class Notes
        </h1>
        <p className="muted m-0 max-w-[380px] text-[0.92rem] leading-relaxed">
          Sign in to open your class notes mind map and keep study materials neatly organized.
        </p>
        <div>
          <button
            type="button"
            className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-2 px-5"
            onClick={() => router.push("/signin")}
          >
            <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign In</span>
          </button>
        </div>
      </section>
    );
  }

  const canDelete = Boolean(
    user.role === "admin" || activeClass?.isTeacherInClass || activeClass?.isCrInClass,
  );

  return (
    <div className="stack gap-3">
      {/* Top Notes Header: Left = Class selector (when multi-class) + Search; Right = Upload button ONLY when permitted */}
      <div className="row flex-wrap items-center justify-between gap-2.5">
        <div className="row flex-1 flex-wrap items-center gap-2">
          {!initialClassId && classes.length > 1 && (
            <select
              className="select sc-input"
              aria-label="Select class"
              value={activeClassId}
              onChange={(e) => setActiveClassId(e.target.value)}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          {!initialClassId && classes.length === 1 && (
            <span className="badge badge--ok">{classes[0]!.name}</span>
          )}
          <input
            ref={searchInputRef}
            type="search"
            className="input sc-input flex-1"
            style={{ minWidth: "200px" }}
            aria-label="Search class notes"
            placeholder={`Search notes in ${displayClassName} (press /)`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {canUpload && (
          <button
            type="button"
            className="btn sc-btn-primary inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5"
            onClick={() => {
              setUploadOutcome(null);
              setError(null);
              setUploadOpen(true);
            }}
          >
            <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Upload</span>
          </button>
        )}
      </div>

      {error && (
        <div className="sc-alert sc-alert--error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="sc-alert sc-alert--success" role="status">
          {notice}
        </div>
      )}
      {uploadOutcome && uploadOutcome.outcome !== "accepted" && (
        <div className="alert">
          {uploadOutcome.outcome}: {uploadOutcome.message}
        </div>
      )}

      {!initialClassId && classes.length === 0 ? (
        <section className="card stack sc-enter items-center px-6 py-9 text-center">
          <div
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)]"
          >
            <BookOpen className="h-6 w-6 opacity-85" />
          </div>
          <p className="muted m-0 max-w-[420px] text-[0.92rem] leading-relaxed">
            Your notes space is ready — join or create a class to start collecting shared notes and
            study guides.
          </p>
          <button
            type="button"
            className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center px-5"
            onClick={() => router.push("/classes")}
          >
            Open Classes
          </button>
        </section>
      ) : loadingNotes && resources.length === 0 ? (
        <LoadingScreen message={`Loading ${displayClassName} notes...`} />
      ) : (
        <NotesMindMap
          classNameTitle={displayClassName}
          resources={resources}
          onPreview={(item) => void handleOpenPreview(item)}
          onDownload={(item) => void handleDownload(item)}
          onToggleBookmark={(item) => void handleToggleBookmark(item)}
          onDelete={(item) => void handleDelete(item)}
          canDelete={canDelete}
        />
      )}

      {/* Sandboxed In-Place File Preview Modal (No Route Redirect) */}
      {viewerResource && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setViewerResource(null);
              setViewerTextContent(null);
            }
          }}
        >
          <DialogContent aria-label={viewerResource.generatedName ?? viewerResource.originalName}>
            <div className="row items-center justify-between gap-2">
              <DialogTitle className="card__title m-0 truncate">
                {viewerResource.generatedName ?? viewerResource.originalName}
              </DialogTitle>
              <div className="row shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  className="btn btn--secondary !min-h-9 !px-3 !py-1 text-xs"
                  onClick={() => void handleDownload(viewerResource)}
                >
                  Download
                </button>
                <button
                  type="button"
                  aria-label="Close"
                  className="btn btn--secondary !min-h-9 !px-3 !py-1 text-xs"
                  onClick={() => {
                    setViewerResource(null);
                    setViewerSignedUrl(null);
                    setViewerTextContent(null);
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
            <DialogDescription className="muted m-0 text-xs">
              {viewerResource.subjectName ?? "Class Note"}
              {viewerResource.moduleName ? ` · ${viewerResource.moduleName}` : ""}
            </DialogDescription>
            {!viewerSignedUrl ? (
              <div className="muted py-8 text-center text-sm">Preparing in-place preview…</div>
            ) : viewerResource.mimeType.startsWith("image/") ? (
              <img
                src={viewerSignedUrl}
                alt={viewerResource.generatedName ?? viewerResource.originalName}
                className="max-h-[62vh] w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] object-contain"
              />
            ) : viewerTextContent !== null ? (
              <pre className="max-h-[62vh] overflow-auto whitespace-pre-wrap rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-xs leading-relaxed text-[var(--text)]">
                {viewerTextContent}
              </pre>
            ) : viewerResource.mimeType === "application/pdf" ||
              viewerResource.mimeType.startsWith("text/") ? (
              <iframe
                title={viewerResource.generatedName ?? viewerResource.originalName}
                sandbox=""
                referrerPolicy="no-referrer"
                src={viewerSignedUrl}
                className="h-[62vh] w-full rounded-lg border border-[var(--border)] bg-white"
              />
            ) : (
              <div className="list-item stack gap-2 py-6 text-center">
                <strong>{viewerResource.originalName}</strong>
                {viewerResource.summary ? (
                  <p className="muted m-0 text-sm">{viewerResource.summary}</p>
                ) : (
                  <p className="muted m-0 text-sm">
                    Inline preview is not supported for this document format. Download to open it
                    locally.
                  </p>
                )}
                <div className="row justify-center">
                  <button
                    type="button"
                    className="btn sc-btn-primary"
                    onClick={() => void handleDownload(viewerResource)}
                  >
                    Download File
                  </button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* Permission-Gated Class Note Upload Dialog */}
      {uploadOpen && canUpload && (
        <Dialog
          open
          onOpenChange={(open) => (!open && !uploading ? setUploadOpen(false) : undefined)}
        >
          <DialogContent aria-label={`Upload notes to ${displayClassName}`}>
            <DialogTitle className="card__title m-0">Upload Note · {displayClassName}</DialogTitle>
            <DialogDescription className="muted m-0 text-xs">
              Files are magic-byte verified, scanned, and shared strictly with {displayClassName}.
            </DialogDescription>
            <form className="stack gap-2.5" onSubmit={(e) => void handleUploadSubmit(e)}>
              <div className="row flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.txt,.md,.csv,.doc,.docx,.ppt,.pptx,.xlsx,image/png,image/jpeg,image/webp"
                  aria-label="Choose note file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setSelectedFile(f);
                    if (f && !noteTitle) setNoteTitle(f.name.replace(/\.[^.]+$/, ""));
                  }}
                />
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Choose File
                </button>
                <span className="muted text-xs">
                  {selectedFile ? selectedFile.name : "No file selected"}
                </span>
              </div>

              <label className="sc-field">
                <span className="sc-field__label">Note Title</span>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="e.g. Unit 2 — Pointers & Memory"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                />
              </label>

              <div className="grid-2">
                <label className="sc-field">
                  <span className="sc-field__label">Module / Unit</span>
                  <input
                    type="text"
                    className="input sc-input"
                    placeholder="e.g. Module 2"
                    value={noteModule}
                    onChange={(e) => setNoteModule(e.target.value)}
                  />
                </label>
                <label className="sc-field">
                  <span className="sc-field__label">Category</span>
                  <select
                    className="select sc-input"
                    value={noteCategory}
                    onChange={(e) => setNoteCategory(e.target.value as DocumentCategory)}
                  >
                    {DOCUMENT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="row mt-1 justify-end gap-2">
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={uploading}
                  onClick={() => setUploadOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn sc-btn-primary"
                  disabled={!selectedFile || uploading}
                >
                  {uploading ? "Uploading…" : "Upload Note"}
                </button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
