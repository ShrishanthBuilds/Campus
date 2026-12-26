"use client";

import { useState, type ChangeEvent, type FormEvent } from "react";
import type {
  AcademicCatalogPayload,
  WhoCanEditInfo,
  WhoCanPostResources,
  WhoCanSendMessages,
} from "@smartcampus/contracts";
import { createClassRoom } from "../../lib/api";
import { formatSemLabel, parseSemesterNumber } from "../../lib/semester";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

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

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-[620px] max-h-[90vh]">
        <div className="row items-center justify-between">
          <div>
            <DialogTitle className="card__title m-0">Create New Class</DialogTitle>
            <DialogDescription className="muted m-0 mt-0.5 text-xs">
              Configure group details, sem, and class permissions.
            </DialogDescription>
          </div>
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>

        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}

        <form className="stack" onSubmit={(e) => void handleSubmit(e)}>
          <div className="row items-center gap-3.5">
            {/^(\/(?!\/)|https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(
              logoUrl.trim(),
            ) ? (
              <img
                src={logoUrl}
                alt="Class logo preview"
                width={64}
                height={64}
                className="h-16 w-16 rounded-2xl border border-[var(--border)] object-cover"
              />
            ) : (
              <div className="sc-avatar-fallback inline-flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-[1.3rem] font-bold">
                {(name.trim() || "CL").slice(0, 2).toUpperCase()}
              </div>
            )}
            <div className="stack flex-1 gap-1.5">
              <label className="sc-field__label">Class Logo (upload image or URL)</label>
              <div className="row flex-wrap gap-2">
                <label className="btn btn--secondary cursor-pointer">
                  Upload Logo
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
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
            <span className="sc-field__label">Sem (optional)</span>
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
                    {match ? formatSemLabel(match.name) : `Sem ${num}`}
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
                    {formatSemLabel(s.name)}
                  </option>
                ))}
              <option value="__custom__">Custom sem number…</option>
            </select>
          </label>
          {semesterId === "__custom__" && (
            <label className="sc-field">
              <span className="sc-field__label">Custom Sem Number</span>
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

          <div className="list-item stack gap-2.5">
            <strong className="text-[0.92rem]">Group Permissions (WhatsApp-style)</strong>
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

          <div className="row justify-end gap-2">
            <button type="button" className="btn btn--secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn sc-btn-primary" disabled={submitting}>
              {submitting ? "Creating..." : "Create Class"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
