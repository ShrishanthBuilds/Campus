"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AcademicCatalogPayload,
  WhoCanEditInfo,
  WhoCanPostResources,
  WhoCanSendMessages,
} from "@smartcampus/contracts";
import { createClassRoom } from "../../lib/api";
import { parseSemesterNumber } from "../../lib/semester";

export function resizeLogoToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file."));
      img.onload = () => {
        const maxSize = 256;
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/webp", 0.86));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function ClassCreateModal({
  catalog,
  defaultBranchId,
  onClose,
  onCreated,
}: {
  readonly catalog: AcademicCatalogPayload | null;
  readonly defaultBranchId: string;
  readonly onClose: () => void;
  readonly onCreated: (classId: string) => void;
}) {
  const colleges = catalog?.colleges ?? [];
  const branches = catalog?.branches ?? [];
  const semesters = catalog?.semesters ?? [];

  const initialBranch = branches.find((b) => b.id === defaultBranchId) ?? branches[0];
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const [collegeId, setCollegeId] = useState(initialBranch?.collegeId ?? colleges[0]?.id ?? "");
  const [branchId, setBranchId] = useState(initialBranch?.id ?? "");
  const [semesterId, setSemesterId] = useState("");
  const [customSemesterNum, setCustomSemesterNum] = useState("");
  const [whoCanSendMessages, setWhoCanSendMessages] = useState<WhoCanSendMessages>("everyone");
  const [whoCanEditInfo, setWhoCanEditInfo] = useState<WhoCanEditInfo>("teachers_only");
  const [whoCanPostResources, setWhoCanPostResources] = useState<WhoCanPostResources>("everyone");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const filteredBranches = branches.filter((b) => !collegeId || b.collegeId === collegeId);
  const filteredSemesters = semesters.filter((s) => !branchId || s.branchId === branchId);

  async function handleLogoFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      setLogoUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load logo.");
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !collegeId) {
      setError("Class name and college are required.");
      return;
    }
    setError(null);
    let resolvedSemesterId: string | null = semesterId || null;
    let resolvedSemesterNumber: number | null = null;
    if (semesterId.startsWith("__num__:")) {
      resolvedSemesterNumber = Number(semesterId.slice("__num__:".length));
      resolvedSemesterId = null;
    } else if (semesterId === "__custom__") {
      const parsedSem = Number.parseInt(customSemesterNum.trim(), 10);
      if (!Number.isFinite(parsedSem) || parsedSem < 1 || parsedSem > 99) {
        setError("Enter a valid custom semester number between 1 and 99.");
        return;
      }
      resolvedSemesterNumber = parsedSem;
      resolvedSemesterId = null;
    }
    setSubmitting(true);
    const res = await createClassRoom({
      name: name.trim(),
      collegeId,
      branchId: branchId || null,
      semesterId: resolvedSemesterId,
      semesterNumber: resolvedSemesterNumber,
      description: description.trim() || null,
      logoUrl: logoUrl.trim() || null,
      whoCanSendMessages,
      whoCanEditInfo,
      whoCanPostResources,
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    onCreated(res.data.id);
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create Class"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(5, 8, 22, 0.84)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "16px",
        zIndex: 10000,
      }}
    >
      <div
        className="card stack sc-enter"
        style={{ width: "min(620px, 100%)", maxHeight: "90vh", overflowY: "auto" }}
      >
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <h2 className="card__title" style={{ margin: 0 }}>
            Create New Class
          </h2>
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}

        <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
          <div className="row" style={{ gap: "14px", alignItems: "center" }}>
            {logoUrl ? (
              <img
                src={logoUrl}
                alt="Class logo preview"
                width={64}
                height={64}
                style={{
                  borderRadius: "16px",
                  objectFit: "cover",
                  border: "1px solid var(--border)",
                }}
              />
            ) : (
              <div
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: "16px",
                  background: "linear-gradient(135deg, #0ea5e9, #6366f1)",
                  color: "#fff",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontWeight: 700,
                  fontSize: "1.3rem",
                  flexShrink: 0,
                }}
              >
                {(name.trim() || "CL").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="stack" style={{ flex: 1, gap: "6px" }}>
              <label className="sc-field__label">Class Logo (upload image or URL)</label>
              <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                <label className="btn btn--secondary" style={{ cursor: "pointer" }}>
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    onChange={(e) => void handleLogoFile(e)}
                  />
                </label>
                {logoUrl ? (
                  <button type="button" className="btn btn--ghost" onClick={() => setLogoUrl("")}>
                    Clear
                  </button>
                ) : null}
              </div>
            </div>
          </div>

          <label className="sc-field">
            <span className="sc-field__label">Class Name</span>
            <input
              className="input sc-input"
              required
              minLength={2}
              maxLength={120}
              placeholder="e.g. CSE 3rd Sem — Section A"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <label className="sc-field">
            <span className="sc-field__label">Description (optional)</span>
            <textarea
              className="input sc-input"
              rows={2}
              maxLength={500}
              placeholder="Class announcements, lab updates, and study notes."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>

          <div className="grid-2">
            <label className="sc-field">
              <span className="sc-field__label">College</span>
              <select
                className="select sc-input"
                value={collegeId}
                required
                onChange={(e) => {
                  const nextCol = e.target.value;
                  setCollegeId(nextCol);
                  const nextBranch = branches.find((b) => b.collegeId === nextCol);
                  setBranchId(nextBranch?.id ?? "");
                  setSemesterId("");
                }}
              >
                <option value="">Select college…</option>
                {colleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="sc-field">
              <span className="sc-field__label">Branch / Department</span>
              <select
                className="select sc-input"
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setSemesterId("");
                }}
              >
                <option value="">All / General</option>
                {filteredBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="sc-field">
            <span className="sc-field__label">Semester (optional)</span>
            <select
              className="select sc-input"
              value={semesterId}
              onChange={(e) => setSemesterId(e.target.value)}
            >
              <option value="">All / Not specified</option>
              {Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => {
                const match = filteredSemesters.find((s) => parseSemesterNumber(s) === num);
                return (
                  <option key={`builtin-sem-${num}`} value={match ? match.id : `__num__:${num}`}>
                    {match ? match.name : `Semester ${num}`}
                  </option>
                );
              })}
              {filteredSemesters
                .filter((s) => {
                  const n = parseSemesterNumber(s);
                  return n === null || n < 1 || n > 12;
                })
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              <option value="__custom__">Custom semester number…</option>
            </select>
          </label>
          {semesterId === "__custom__" && (
            <label className="sc-field">
              <span className="sc-field__label">Custom Semester Number</span>
              <input
                type="number"
                min={1}
                max={99}
                step={1}
                className="input sc-input"
                placeholder="e.g. 13"
                value={customSemesterNum}
                onChange={(e) => setCustomSemesterNum(e.target.value)}
              />
            </label>
          )}

          <div className="list-item stack" style={{ gap: "10px" }}>
            <strong style={{ fontSize: "0.92rem" }}>Group Permissions (WhatsApp-style)</strong>
            <div className="grid-2">
              <label className="sc-field">
                <span className="sc-field__label">Who can send messages</span>
                <select
                  className="select sc-input"
                  value={whoCanSendMessages}
                  onChange={(e) => setWhoCanSendMessages(e.target.value as WhoCanSendMessages)}
                >
                  <option value="everyone">Everyone (Teachers, CR, Students)</option>
                  <option value="teachers_cr">Teachers &amp; Class CR only</option>
                  <option value="teachers_only">Teachers only</option>
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Who can edit class info</span>
                <select
                  className="select sc-input"
                  value={whoCanEditInfo}
                  onChange={(e) => setWhoCanEditInfo(e.target.value as WhoCanEditInfo)}
                >
                  <option value="teachers_only">Teachers only</option>
                  <option value="teachers_cr">Teachers &amp; Class CR</option>
                  <option value="everyone">Teachers, CR &amp; Students (+ student)</option>
                </select>
              </label>
            </div>
            <label className="sc-field">
              <span className="sc-field__label">Who can attach files &amp; resources in chat</span>
              <select
                className="select sc-input"
                value={whoCanPostResources}
                onChange={(e) => setWhoCanPostResources(e.target.value as WhoCanPostResources)}
              >
                <option value="everyone">Everyone</option>
                <option value="teachers_cr">Teachers &amp; Class CR only</option>
                <option value="teachers_only">Teachers only</option>
              </select>
            </label>
          </div>

          <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
            <button type="button" className="btn btn--secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn sc-btn-primary" disabled={submitting}>
              {submitting ? "Creating..." : "Create Class"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}
