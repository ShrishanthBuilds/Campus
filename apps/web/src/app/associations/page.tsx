"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type { AcademicCatalogPayload, AuthenticatedUser } from "@smartcampus/contracts";
import {
  assignClassCr,
  createAssociation,
  decideClassMember,
  decideClassTeacherRequest,
  fetchAssociations,
  fetchCurrentUser,
  fetchOnboardingCatalog,
  renameAssociation,
  requestClassTeacher,
  sendClassReminder,
  updateAssociationClass,
  uploadClassTimetable,
  type AssociationClassDto,
  type AssociationsPayload,
} from "../../lib/api";

function dedupeByName<T extends { readonly name: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.name.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";

export default function AssociationsPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [data, setData] = useState<AssociationsPayload | null>(null);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create association form (HOD / Admin)
  const [assocName, setAssocName] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [classCount, setClassCount] = useState(2);
  const [classNamesRaw, setClassNamesRaw] = useState("");
  const [defaultBranchId, setDefaultBranchId] = useState("");
  const [defaultSemesterId, setDefaultSemesterId] = useState("");

  const [uploadingClassId, setUploadingClassId] = useState<string | null>(null);

  // Edit class modal
  const [editingClass, setEditingClass] = useState<AssociationClassDto | null>(null);
  const [editClassName, setEditClassName] = useState("");
  const [editBranchId, setEditBranchId] = useState("");
  const [editSemesterId, setEditSemesterId] = useState("");
  const [editTeacherId, setEditTeacherId] = useState("");

  // One-click reminder modal
  const [reminderClass, setReminderClass] = useState<AssociationClassDto | null>(null);
  const [remTitle, setRemTitle] = useState("");
  const [remMessage, setRemMessage] = useState("");
  const [remMode, setRemMode] = useState<"now" | "custom">("now");
  const [remDateTime, setRemDateTime] = useState("");

  async function loadAll() {
    setError(null);
    try {
      const me = await fetchCurrentUser();
      if (!me.ok) {
        setUser(null);
        router.replace("/signin?next=%2Fassociations");
        return;
      }
      setUser(me.data.user);
      if (
        me.data.user.role !== "hod" &&
        me.data.user.role !== "teacher" &&
        me.data.user.role !== "cr"
      ) {
        router.replace("/");
        return;
      }

      const [assocRes, catRes] = await Promise.all([fetchAssociations(), fetchOnboardingCatalog()]);
      if (assocRes.ok) {
        setData(assocRes.data);
      } else {
        setError(assocRes.error.message);
      }
      if (catRes.ok) {
        setCatalog(catRes.data);
        if (catRes.data.colleges[0]) {
          setCollegeId((prev) => prev || catRes.data.colleges[0]!.id);
        }
      }
    } catch {
      setError("Failed to load associations. Please refresh and try again.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    const onRoleSync = () => void loadAll();
    window.addEventListener("sc-role-synced", onRoleSync);
    window.addEventListener("sc-auth-changed", onRoleSync);
    return () => {
      window.removeEventListener("sc-role-synced", onRoleSync);
      window.removeEventListener("sc-auth-changed", onRoleSync);
    };
  }, []);

  const createBranches = useMemo(
    () =>
      dedupeByName(
        (catalog?.branches ?? []).filter((b) => !collegeId || b.collegeId === collegeId),
      ),
    [catalog, collegeId],
  );
  const createSemesters = useMemo(
    () =>
      dedupeByName(
        (catalog?.semesters ?? []).filter(
          (s) => !defaultBranchId || s.branchId === defaultBranchId,
        ),
      ),
    [catalog, defaultBranchId],
  );
  const editBranches = useMemo(() => dedupeByName(catalog?.branches ?? []), [catalog]);
  const editSemesters = useMemo(
    () =>
      dedupeByName(
        (catalog?.semesters ?? []).filter((s) => !editBranchId || s.branchId === editBranchId),
      ),
    [catalog, editBranchId],
  );

  if (loading) return <LoadingScreen message="Loading associations..." />;

  if (!user) {
    return (
      <div className="card stack">
        <h1 className="page-title">Associations & Classes</h1>
        <p className="muted">Redirecting to sign in…</p>
        <div>
          <SignInButton next="/associations" label="Sign In to Continue" />
        </div>
      </div>
    );
  }

  if (user.role !== "hod" && user.role !== "teacher" && user.role !== "cr") {
    return (
      <div className="card stack">
        <h1 className="page-title">Associations & Classes</h1>
        <p className="muted">
          Associations are available for Head of Department (HOD), Teacher, and CR accounts only.
          Redirecting…
        </p>
      </div>
    );
  }

  const isHodOrAdmin = user.role === "hod";
  const isTeacher = user.role === "teacher";
  const isCr = user.role === "cr";

  async function handleCreateAssociation(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const classNames = classNamesRaw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await createAssociation({
      name: assocName.trim(),
      collegeId,
      classCount,
      classNames: classNames.length > 0 ? classNames : undefined,
      branchId: defaultBranchId || undefined,
      semesterId: defaultSemesterId || undefined,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setAssocName("");
    setClassNamesRaw("");
    setNotice(`Created association "${res.data.name}" with ${classCount} class(es).`);
    await loadAll();
  }

  async function handleSaveClass(e: FormEvent) {
    e.preventDefault();
    if (!editingClass) return;
    setError(null);
    const res = await updateAssociationClass(editingClass.id, {
      name: editClassName.trim() || undefined,
      branchId: editBranchId || null,
      semesterId: editSemesterId || null,
      classTeacherId: editTeacherId || null,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setEditingClass(null);
    setNotice(`Updated class "${res.data.name}".`);
    await loadAll();
  }

  async function handleSendReminder(e: FormEvent) {
    e.preventDefault();
    if (!reminderClass) return;
    setError(null);
    const scheduledFor =
      remMode === "now" || !remDateTime
        ? new Date().toISOString()
        : new Date(remDateTime).toISOString();
    const res = await sendClassReminder(reminderClass.id, {
      title: remTitle.trim(),
      message: remMessage.trim() || undefined,
      scheduledFor,
    });
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setReminderClass(null);
    setRemTitle("");
    setRemMessage("");
    setNotice(`Reminder sent/scheduled for ${reminderClass.name}.`);
  }

  function copyInviteLink(inviteCode: string) {
    const url = `${window.location.origin}/join/${inviteCode}`;
    void navigator.clipboard?.writeText(url);
    setNotice(`Copied invite link: ${url}`);
  }

  async function handleTimetableUpload(classId: string, file: File | null) {
    if (!file) return;
    setError(null);
    setNotice(null);
    setUploadingClassId(classId);
    const res = await uploadClassTimetable(classId, file);
    setUploadingClassId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(
      `Uploaded timetable "${res.data.sourceName ?? file.name}" (${res.data.entries.length} entries).`,
    );
    await loadAll();
  }

  const summary = data?.summary;

  return (
    <div className="stack">
      <section className="card stack sc-enter sc-hover-lift">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              Associations & Classes
            </h1>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              {user.role === "hod"
                ? "Create associations, assign class teachers, and monitor combined class statistics."
                : isCr
                  ? "View your assigned class under your teacher, timetable, and public classmate profiles."
                  : "Manage your assigned classes, upload timetables, and send one-click reminders."}
            </p>
          </div>
        </div>

        {summary && !isCr ? (
          <div className="grid-3">
            <div className="stat-card">
              <div className="stat-card__label">Associations / Classes</div>
              <div className="stat-card__value">
                {summary.associationCount} / {summary.classCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-card__label">Total Students</div>
              <div className="stat-card__value">{summary.totalStudents}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card__label">Files / Events</div>
              <div className="stat-card__value">
                {summary.totalFiles} / {summary.totalEvents}
              </div>
            </div>
          </div>
        ) : null}

        {error ? <div className="alert alert--error">{error}</div> : null}
        {notice ? <div className="alert alert--ok">{notice}</div> : null}
      </section>

      {isHodOrAdmin ? (
        <section className="card stack">
          <h2 className="card__title">Create New Association (HOD)</h2>
          <form className="stack" onSubmit={handleCreateAssociation}>
            <div className="grid-2">
              <label className="sc-field">
                <span className="sc-field__label">Association Name</span>
                <input
                  className="input sc-input"
                  required
                  placeholder="e.g. CSE Department 2026"
                  value={assocName}
                  onChange={(e) => setAssocName(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">College / Institution</span>
                <select
                  className="select sc-input"
                  required
                  value={collegeId}
                  onChange={(e) => {
                    setCollegeId(e.target.value);
                    setDefaultBranchId("");
                    setDefaultSemesterId("");
                  }}
                >
                  <option value="">Select college…</option>
                  {(catalog?.colleges ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Number of Classes</span>
                <input
                  type="number"
                  min={1}
                  max={40}
                  className="input sc-input"
                  value={classCount}
                  onChange={(e) => setClassCount(Number(e.target.value) || 1)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">
                  Custom Class Names (optional, comma-separated)
                </span>
                <input
                  className="input sc-input"
                  placeholder="Leave blank for Class 1, Class 2..."
                  value={classNamesRaw}
                  onChange={(e) => setClassNamesRaw(e.target.value)}
                />
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Default Branch (optional)</span>
                <select
                  className="select sc-input"
                  value={defaultBranchId}
                  onChange={(e) => {
                    setDefaultBranchId(e.target.value);
                    setDefaultSemesterId("");
                  }}
                >
                  <option value="">Any branch…</option>
                  {createBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field__label">Default Semester (optional)</span>
                <select
                  className="select sc-input"
                  value={defaultSemesterId}
                  onChange={(e) => setDefaultSemesterId(e.target.value)}
                >
                  <option value="">Any semester…</option>
                  {createSemesters.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <button type="submit" className="btn btn--primary">
                Create Association & Classes
              </button>
            </div>
          </form>
        </section>
      ) : null}

      {isHodOrAdmin && (data?.teacherRequests.length ?? 0) > 0 ? (
        <section className="card stack">
          <h2 className="card__title">Teacher Class Requests</h2>
          <div className="stack">
            {data!.teacherRequests.map((req) => (
              <div
                key={req.id}
                className="list-item row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <div>
                  <strong>{req.teacherName ?? req.teacherEmail}</strong> requested{" "}
                  <strong>{req.className}</strong> ({req.associationName})
                  {req.note ? <div className="muted">{req.note}</div> : null}
                </div>
                <div className="row" style={{ gap: "8px" }}>
                  <button
                    type="button"
                    className="btn btn--primary"
                    onClick={async () => {
                      await decideClassTeacherRequest(req.id, "approved");
                      setNotice(
                        `Approved ${req.teacherName ?? req.teacherEmail} as Class Teacher.`,
                      );
                      await loadAll();
                    }}
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    className="btn btn--danger"
                    onClick={async () => {
                      await decideClassTeacherRequest(req.id, "rejected");
                      await loadAll();
                    }}
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {(data?.associations ?? []).map((assoc) => (
        <section key={assoc.id} className="card stack">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h2 className="card__title" style={{ margin: 0 }}>
                {assoc.name}
              </h2>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: "13px" }}>
                {assoc.collegeName} · Created by{" "}
                <strong>{assoc.createdByName ?? assoc.headTeacherName ?? "HOD"}</strong> ·{" "}
                {new Date(assoc.createdAt).toLocaleString()}
              </p>
            </div>
            {isHodOrAdmin ? (
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  const next = window.prompt("New association name:", assoc.name);
                  if (next && next.trim()) {
                    await renameAssociation(assoc.id, next.trim());
                    await loadAll();
                  }
                }}
              >
                Rename Association
              </button>
            ) : null}
          </div>

          <div className="grid-2">
            {assoc.classes.map((cls) => (
              <div key={cls.id} className="list-item stack" style={{ gap: "8px" }}>
                <div
                  className="row"
                  style={{ justifyContent: "space-between", alignItems: "center" }}
                >
                  <strong>{cls.name}</strong>
                  {!isCr && cls.memberCount !== null ? (
                    <span className="badge">
                      {cls.memberCount} students · {cls.fileCount ?? 0} files ·{" "}
                      {cls.eventCount ?? 0} events
                    </span>
                  ) : null}
                </div>
                <div className="muted" style={{ fontSize: "13px" }}>
                  Branch: {cls.branchName ?? "General"} · Semester: {cls.semesterLabel ?? "All"}
                </div>
                <div className="muted" style={{ fontSize: "13px" }}>
                  Class Teacher:{" "}
                  <strong>
                    {cls.classTeacher?.displayName ?? cls.classTeacher?.email ?? "Unassigned"}
                  </strong>
                  {cls.cr ? ` · CR: ${cls.cr.displayName ?? cls.cr.email}` : ""}
                  {cls.createdAt
                    ? ` · Created ${new Date(cls.createdAt).toLocaleDateString()}`
                    : ""}
                </div>
                {isHodOrAdmin || cls.classTeacher?.id === user.id ? (
                  <div className="muted" style={{ fontSize: "12.5px" }}>
                    Invite Code: <code>{cls.inviteCode}</code>
                  </div>
                ) : null}

                <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                  {isHodOrAdmin || cls.classTeacher?.id === user.id ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => copyInviteLink(cls.inviteCode)}
                    >
                      Copy Invite Link
                    </button>
                  ) : null}

                  {isHodOrAdmin ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setEditingClass(cls);
                        setEditClassName(cls.name);
                        setEditBranchId(cls.branchId ?? "");
                        setEditSemesterId(cls.semesterId ?? "");
                        setEditTeacherId(cls.classTeacher?.id ?? "");
                      }}
                    >
                      Edit / Assign Teacher
                    </button>
                  ) : null}

                  {isTeacher && cls.classTeacher?.id === user.id ? (
                    <button
                      type="button"
                      className="btn btn--primary"
                      onClick={() => {
                        setReminderClass(cls);
                        setRemMode("now");
                        setRemTitle("");
                        setRemMessage("");
                      }}
                    >
                      Remind Class
                    </button>
                  ) : null}

                  {isHodOrAdmin || cls.classTeacher?.id === user.id ? (
                    <label className="btn" style={{ cursor: "pointer" }}>
                      {uploadingClassId === cls.id ? "Uploading…" : "Upload Timetable"}
                      <input
                        type="file"
                        accept="image/*,.doc,.docx,.pdf,.txt,.csv,.md"
                        style={{ display: "none" }}
                        disabled={uploadingClassId === cls.id}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.target.value = "";
                          void handleTimetableUpload(cls.id, file);
                        }}
                      />
                    </label>
                  ) : null}

                  {isTeacher && !cls.classTeacher ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={async () => {
                        const res = await requestClassTeacher(
                          cls.id,
                          "Requesting class teacher assignment",
                        );
                        if (res.ok) setNotice(`Requested HOD to assign you to ${cls.name}.`);
                        else setError(res.error.message);
                      }}
                    >
                      Request Class Teacher
                    </button>
                  ) : null}
                </div>

                {(cls.pendingMembers?.length ?? 0) > 0 &&
                (isHodOrAdmin || cls.classTeacher?.id === user.id) ? (
                  <div
                    className="stack"
                    style={{
                      gap: "6px",
                      marginTop: "6px",
                      paddingTop: "8px",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: "12.5px" }}>
                      Pending Join Requests ({cls.pendingMembers!.length})
                    </strong>
                    {cls.pendingMembers!.map((m) => (
                      <div
                        key={m.id}
                        className="row"
                        style={{ justifyContent: "space-between", alignItems: "center" }}
                      >
                        <span style={{ fontSize: "12.5px" }}>
                          {m.studentName} <span className="muted">({m.studentEmail})</span>
                        </span>
                        <div className="row" style={{ gap: "6px" }}>
                          <button
                            type="button"
                            className="btn btn--primary"
                            onClick={async () => {
                              const res = await decideClassMember(cls.id, m.id, "accept");
                              if (res.ok) {
                                setNotice(`Approved ${m.studentName} for ${cls.name}.`);
                                await loadAll();
                              } else {
                                setError(res.error.message);
                              }
                            }}
                          >
                            Accept
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={async () => {
                              const res = await decideClassMember(cls.id, m.id, "reject");
                              if (res.ok) {
                                setNotice(`Declined ${m.studentName}.`);
                                await loadAll();
                              } else {
                                setError(res.error.message);
                              }
                            }}
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}

                {(isHodOrAdmin || cls.classTeacher?.id === user.id) &&
                (cls.classMembers?.length ?? 0) > 0 ? (
                  <div className="row" style={{ gap: "8px", alignItems: "center" }}>
                    <label className="muted" style={{ fontSize: "12.5px" }}>
                      Assign CR:
                    </label>
                    <select
                      className="select sc-input"
                      aria-label={`Assign CR for ${cls.name}`}
                      value={cls.cr?.id ?? ""}
                      onChange={async (e) => {
                        const nextCrId = e.target.value || null;
                        const res = await assignClassCr(cls.id, nextCrId);
                        if (res.ok) {
                          setNotice(
                            nextCrId
                              ? `Assigned CR for ${cls.name}.`
                              : `Removed CR from ${cls.name}.`,
                          );
                          await loadAll();
                        } else {
                          setError(res.error.message);
                        }
                      }}
                    >
                      <option value="">No CR assigned</option>
                      {cls.classMembers!.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.email})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {isCr ? (
                  <div
                    className="stack"
                    style={{
                      gap: "4px",
                      marginTop: "6px",
                      paddingTop: "8px",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: "12.5px" }}>
                      Public Profiles ({cls.publicMembers?.length ?? 0})
                    </strong>
                    {(cls.publicMembers?.length ?? 0) === 0 ? (
                      <div className="muted" style={{ fontSize: "12px" }}>
                        No public student profiles in this class. Private profiles are hidden.
                      </div>
                    ) : (
                      cls.publicMembers!.map((pm) => (
                        <div key={pm.id} className="muted" style={{ fontSize: "12px" }}>
                          {pm.name} · {pm.email}
                        </div>
                      ))
                    )}
                  </div>
                ) : null}

                {(cls.timetableEntries?.length ?? 0) > 0 ? (
                  <div
                    className="stack"
                    style={{
                      gap: "4px",
                      marginTop: "6px",
                      paddingTop: "8px",
                      borderTop: "1px solid var(--border)",
                    }}
                  >
                    <strong style={{ fontSize: "12.5px" }}>
                      Class Timetable
                      {cls.timetableSourceName ? ` (${cls.timetableSourceName})` : ""}
                    </strong>
                    {cls.timetableEntries!.slice(0, 8).map((entry, idx) => (
                      <div key={idx} className="muted" style={{ fontSize: "12px" }}>
                        <strong>{entry.dayLabel}</strong> · {entry.timeSlot} — {entry.subjectLabel}
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        </section>
      ))}

      {editingClass ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "16px",
          }}
        >
          <form
            className="card stack"
            style={{ width: "100%", maxWidth: "460px" }}
            onSubmit={handleSaveClass}
          >
            <h3 className="card__title">Edit Class — {editingClass.name}</h3>
            <label className="sc-field">
              <span className="sc-field__label">Class Name</span>
              <input
                className="input sc-input"
                value={editClassName}
                onChange={(e) => setEditClassName(e.target.value)}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Assign / Change Class Teacher</span>
              <select
                className="select sc-input"
                value={editTeacherId}
                onChange={(e) => setEditTeacherId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {(data?.teachers ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.displayName ?? t.email} ({t.publicCode ?? t.email})
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Branch</span>
              <select
                className="select sc-input"
                value={editBranchId}
                onChange={(e) => {
                  setEditBranchId(e.target.value);
                  setEditSemesterId("");
                }}
              >
                <option value="">General</option>
                {editBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Semester</span>
              <select
                className="select sc-input"
                value={editSemesterId}
                onChange={(e) => setEditSemesterId(e.target.value)}
              >
                <option value="">All</option>
                {editSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" className="btn" onClick={() => setEditingClass(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {reminderClass ? (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15,23,42,0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
            padding: "16px",
          }}
        >
          <form
            className="card stack"
            style={{ width: "100%", maxWidth: "440px" }}
            onSubmit={handleSendReminder}
          >
            <h3 className="card__title">One-Click Reminder — {reminderClass.name}</h3>
            <label className="sc-field">
              <span className="sc-field__label">Reminder Title</span>
              <input
                className="input sc-input"
                required
                placeholder="e.g. Submit Lab Record / Quiz Tomorrow"
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field__label">Message (optional)</span>
              <textarea
                className="input sc-input"
                rows={3}
                value={remMessage}
                onChange={(e) => setRemMessage(e.target.value)}
              />
            </label>
            <div className="row" style={{ gap: "10px" }}>
              <button
                type="button"
                className={`btn ${remMode === "now" ? "btn--primary" : ""}`}
                onClick={() => setRemMode("now")}
              >
                Now (Default)
              </button>
              <button
                type="button"
                className={`btn ${remMode === "custom" ? "btn--primary" : ""}`}
                onClick={() => setRemMode("custom")}
              >
                Pick Date & Time
              </button>
            </div>
            {remMode === "custom" ? (
              <input
                type="datetime-local"
                className="input sc-input"
                value={remDateTime}
                onChange={(e) => setRemDateTime(e.target.value)}
                required
              />
            ) : null}
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <button type="button" className="btn" onClick={() => setReminderClass(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary">
                Send Reminder
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
