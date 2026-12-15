"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ACCOUNT_STATUSES,
  USER_ROLES,
  type AcademicCatalogPayload,
  type AccountStatus,
  type AdminTelemetryPayload,
  type AdminUserSummary,
  type AuthenticatedUser,
  type UserRole,
} from "@smartcampus/contracts";
import {
  fetchAdminTelemetry,
  fetchAdminUsers,
  fetchCurrentUser,
  fetchOnboardingCatalog,
  updateAdminEmailVerified,
  updateAdminHodBranches,
  updateAdminTeacherBranches,
  updateAdminUserRole,
  updateAdminUserStatus,
} from "../../../lib/api";
import { LoadingScreen } from "../../../components/LoadingScreen";

const PREVIEW_USERS_KEY = "sc_preview_admin_users";

const SEED_PREVIEW_USERS: AdminUserSummary[] = [
  {
    id: "u-admin-1",
    name: "Campus Admin",
    email: "admin@smartcampus.local",
    role: "admin",
    accountStatus: "active",
    emailVerified: true,
    photoUrl: null,
    hodBranchIds: [],
    teacherBranchIds: [],
    whatsappPhoneE164: null,
  },
  {
    id: "u-hod-1",
    name: "Dr. Meera Iyer",
    email: "hod.cse@smartcampus.local",
    role: "hod",
    accountStatus: "active",
    emailVerified: true,
    photoUrl: null,
    hodBranchIds: [],
    teacherBranchIds: [],
    whatsappPhoneE164: null,
  },
  {
    id: "u-teacher-1",
    name: "Prof. Ananya Rao",
    email: "ananya.rao@smartcampus.local",
    role: "teacher",
    accountStatus: "active",
    emailVerified: true,
    photoUrl: null,
    hodBranchIds: [],
    teacherBranchIds: [],
    whatsappPhoneE164: null,
  },
  {
    id: "u-cr-1",
    name: "Rohan Verma",
    email: "rohan.cr@smartcampus.local",
    role: "cr",
    accountStatus: "active",
    emailVerified: true,
    photoUrl: null,
    hodBranchIds: [],
    teacherBranchIds: [],
    whatsappPhoneE164: null,
  },
  {
    id: "u-student-1",
    name: "Aarav Sharma",
    email: "aarav.student@smartcampus.local",
    role: "student",
    accountStatus: "active",
    emailVerified: true,
    photoUrl: null,
    hodBranchIds: [],
    teacherBranchIds: [],
    whatsappPhoneE164: null,
  },
];

function loadPreviewAdminUsers(): AdminUserSummary[] {
  if (typeof window === "undefined") return SEED_PREVIEW_USERS;
  try {
    const raw = window.localStorage.getItem(PREVIEW_USERS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AdminUserSummary[];
      if (Array.isArray(parsed)) return parsed;
    }
    window.localStorage.setItem(PREVIEW_USERS_KEY, JSON.stringify(SEED_PREVIEW_USERS));
  } catch {
    // Ignore storage errors
  }
  return SEED_PREVIEW_USERS;
}

function savePreviewAdminUsers(list: AdminUserSummary[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREVIEW_USERS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export default function AdminUsersPage() {
  const [me, setMe] = useState<AuthenticatedUser | null>(null);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [usingLocalList, setUsingLocalList] = useState(false);
  const [telemetry, setTelemetry] = useState<AdminTelemetryPayload | null>(null);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [roleFilter, setRoleFilter] = useState<UserRole | "all">("all");
  const [userSearch, setUserSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add user modal/inline form state per role
  const [addingRole, setAddingRole] = useState<UserRole | null>(null);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");

  // Compact per-user department assignment modal
  const [deptUser, setDeptUser] = useState<AdminUserSummary | null>(null);
  const [deptSearch, setDeptSearch] = useState("");
  const [busyDeptId, setBusyDeptId] = useState<string | null>(null);

  async function loadAdminData(silent = false) {
    if (!silent) setLoading(true);
    setError(null);
    const current = await fetchCurrentUser();
    if (!current.ok) {
      setMe(null);
      setLoading(false);
      return;
    }
    setMe(current.data.user);

    if (current.data.user.role === "admin") {
      const [usersRes, catRes, telRes] = await Promise.all([
        fetchAdminUsers(),
        fetchOnboardingCatalog(),
        fetchAdminTelemetry(),
      ]);
      if (usersRes.ok) {
        setUsingLocalList(false);
        setUsers(usersRes.data.users);
        setDeptUser((prev) =>
          prev ? (usersRes.data.users.find((u) => u.id === prev.id) ?? null) : null,
        );
      } else if (current.data.user.id.startsWith("preview-")) {
        setUsingLocalList(true);
        setUsers(loadPreviewAdminUsers());
      } else {
        setUsingLocalList(false);
        setUsers([]);
        setError(usersRes.error.message);
      }
      if (catRes.ok) setCatalog(catRes.data);
      if (telRes.ok) setTelemetry(telRes.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadAdminData();
  }, []);

  const collegeById = useMemo(
    () => new Map((catalog?.colleges ?? []).map((c) => [c.id, c])),
    [catalog],
  );
  const branchById = useMemo(
    () => new Map((catalog?.branches ?? []).map((b) => [b.id, b])),
    [catalog],
  );

  const modalBranches = useMemo(() => {
    const q = deptSearch.trim().toLowerCase();
    const list = catalog?.branches ?? [];
    if (!q) return list.slice(0, 25);
    return list
      .filter((b) => {
        const col = collegeById.get(b.collegeId);
        return (
          b.name.toLowerCase().includes(q) ||
          b.code.toLowerCase().includes(q) ||
          (col?.name.toLowerCase().includes(q) ?? false) ||
          (col?.code.toLowerCase().includes(q) ?? false)
        );
      })
      .slice(0, 30);
  }, [catalog, deptSearch, collegeById]);

  async function handleRoleChange(userId: string, role: UserRole) {
    setError(null);
    const res = await updateAdminUserRole(userId, role);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadAdminData(true);
  }

  async function handleStatusChange(userId: string, accountStatus: AccountStatus) {
    setError(null);
    const res = await updateAdminUserStatus(userId, accountStatus);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadAdminData(true);
  }

  async function handleToggleVerified(user: AdminUserSummary) {
    setError(null);
    const res = await updateAdminEmailVerified(user.id, !(user.emailVerified ?? false));
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadAdminData(true);
  }

  async function handleToggleHodBranch(user: AdminUserSummary, branchId: string) {
    setError(null);
    setBusyDeptId(branchId);
    const current = new Set(user.hodBranchIds);
    if (current.has(branchId)) current.delete(branchId);
    else current.add(branchId);
    const res = await updateAdminHodBranches(user.id, [...current]);
    setBusyDeptId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadAdminData(true);
  }

  async function handleToggleTeacherBranch(user: AdminUserSummary, branchId: string) {
    setError(null);
    setBusyDeptId(branchId);
    const current = new Set(user.teacherBranchIds ?? []);
    if (current.has(branchId)) current.delete(branchId);
    else current.add(branchId);
    const res = await updateAdminTeacherBranches(user.id, [...current]);
    setBusyDeptId(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadAdminData(true);
  }

  if (loading) {
    return <LoadingScreen message="Loading users, permissions & statistics…" />;
  }

  if (!me) {
    return (
      <section className="card stack sc-enter">
        <h1 className="card__title">Sign in required</h1>
        <p className="muted">
          Use the Sign In button in the top-right corner with an administrator account to manage
          users.
        </p>
      </section>
    );
  }

  if (me.role !== "admin") {
    return (
      <section className="card sc-enter">
        <h1 className="card__title">Admin Console</h1>
        <p className="muted">Only platform administrators can manage roles and permissions.</p>
      </section>
    );
  }

  const perfById = new Map((telemetry?.userPerformance ?? []).map((p) => [p.id, p]));
  const q = userSearch.trim().toLowerCase();
  const filteredUsers = users.filter((u) => {
    if (roleFilter !== "all" && u.role !== roleFilter) return false;
    if (!q) return true;
    return u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  function formatBranchLabel(branchId: string): string {
    const b = branchById.get(branchId);
    if (!b) return branchId.slice(0, 8);
    const col = collegeById.get(b.collegeId);
    return col ? `${b.name} (${col.code})` : b.name;
  }

  function handleAddUserSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!addingRole) return;
    const cleanName = newName.trim();
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanName || !cleanEmail) {
      setError("Please enter both name and email.");
      return;
    }
    if (users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      setError(`A user with email ${cleanEmail} already exists.`);
      return;
    }
    const created: AdminUserSummary = {
      id: `u-${addingRole}-${Date.now()}`,
      name: cleanName,
      email: cleanEmail,
      role: addingRole,
      accountStatus: "active",
      emailVerified: true,
      photoUrl: null,
      hodBranchIds: [],
      teacherBranchIds: [],
      whatsappPhoneE164: null,
    };
    const nextList = [created, ...users];
    setUsers(nextList);
    if (usingLocalList) {
      savePreviewAdminUsers(nextList);
    }
    setRoleFilter(addingRole);
    setNotice(
      `Added ${cleanName} (${cleanEmail}) as ${addingRole.toUpperCase()}${usingLocalList ? " (saved in frontend preview)" : ""}.`,
    );
    setAddingRole(null);
    setNewName("");
    setNewEmail("");
    setError(null);
  }

  const roleCounts = USER_ROLES.reduce(
    (acc, role) => {
      acc[role] = users.filter((u) => u.role === role).length;
      return acc;
    },
    {} as Record<UserRole, number>,
  );

  return (
    <div className="stack">
      <section className="card stack sc-enter sc-hover-lift">
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div>
            <h1 className="card__title" style={{ margin: 0 }}>
              Users, Permissions &amp; Performance
            </h1>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              View admins, HODs, teachers, CRs, and students, or click + next to any role to add a
              person.
            </p>
          </div>
          <div className="row" style={{ flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            <button
              type="button"
              className={`btn ${roleFilter === "all" ? "sc-btn-primary" : "btn--secondary"}`}
              onClick={() => setRoleFilter("all")}
            >
              All ({users.length})
            </button>
            {USER_ROLES.map((r) => (
              <div key={r} className="row" style={{ gap: "2px", alignItems: "center" }}>
                <button
                  type="button"
                  className={`btn ${roleFilter === r ? "sc-btn-primary" : "btn--secondary"}`}
                  onClick={() => setRoleFilter(r)}
                >
                  {r.toUpperCase()} ({roleCounts[r] ?? 0})
                </button>
                <button
                  type="button"
                  className="btn btn--secondary"
                  title={`Add ${r.toUpperCase()}`}
                  aria-label={`Add ${r.toUpperCase()}`}
                  style={{ paddingInline: "0.55rem", fontWeight: 700 }}
                  onClick={() => {
                    setAddingRole(r);
                    setError(null);
                    setNotice(null);
                  }}
                >
                  +
                </button>
              </div>
            ))}
          </div>
        </div>

        {addingRole && (
          <form
            className="card stack"
            style={{ background: "rgba(15, 23, 42, 0.7)", padding: "1rem" }}
            onSubmit={handleAddUserSubmit}
          >
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <strong>Add New {addingRole.toUpperCase()}</strong>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setAddingRole(null)}
              >
                Cancel
              </button>
            </div>
            <div className="grid-2">
              <input
                type="text"
                className="input sc-input"
                placeholder="Full name (e.g. Dr. Priya Nair)"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                required
              />
              <input
                type="email"
                className="input sc-input"
                placeholder="Email address (e.g. partner@college.edu)"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                required
              />
            </div>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="btn sc-btn-primary">
                Add {addingRole.toUpperCase()}
              </button>
            </div>
          </form>
        )}

        <input
          type="text"
          className="input sc-input"
          placeholder="Search user by name or email..."
          value={userSearch}
          onChange={(e) => setUserSearch(e.target.value)}
        />

        {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}
        {error ? <p className="error-text">{error}</p> : null}

        <div className="stack" style={{ gap: "10px" }}>
          {filteredUsers.map((u) => {
            const perf = perfById.get(u.id);
            const assignedBranchIds =
              u.role === "hod"
                ? u.hodBranchIds
                : u.role === "teacher"
                  ? (u.teacherBranchIds ?? [])
                  : [];

            return (
              <div
                key={u.id}
                className="list-item"
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    "minmax(200px, 1.4fr) minmax(180px, 1.2fr) minmax(180px, 1.4fr) minmax(140px, 0.9fr)",
                  gap: "12px",
                  alignItems: "center",
                }}
              >
                <div>
                  <strong style={{ display: "block" }}>{u.name}</strong>
                  <div className="muted" style={{ fontSize: "0.82rem", wordBreak: "break-word" }}>
                    {u.email}
                  </div>
                  {u.whatsappPhoneE164 ? (
                    <div className="muted" style={{ fontSize: "0.78rem" }}>
                      WA: {u.whatsappPhoneE164}
                    </div>
                  ) : null}
                </div>

                <div className="row" style={{ gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <select
                    className="select"
                    aria-label={`Role for ${u.email}`}
                    value={u.role}
                    onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
                  >
                    {USER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select"
                    aria-label={`Status for ${u.email}`}
                    value={u.accountStatus}
                    onChange={(e) => handleStatusChange(u.id, e.target.value as AccountStatus)}
                  >
                    {ACCOUNT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={`btn ${u.emailVerified ? "" : "btn--secondary"}`}
                    style={{ fontSize: "0.75rem", padding: "0.3rem 0.6rem" }}
                    onClick={() => handleToggleVerified(u)}
                  >
                    {u.emailVerified ? "Email Verified" : "Mark Verified"}
                  </button>
                </div>

                <div className="stack" style={{ gap: "6px" }}>
                  {u.role === "hod" || u.role === "teacher" ? (
                    <>
                      <div className="row" style={{ gap: "6px", flexWrap: "wrap" }}>
                        {assignedBranchIds.length === 0 ? (
                          <span className="muted" style={{ fontSize: "0.8rem" }}>
                            No department assigned
                          </span>
                        ) : (
                          assignedBranchIds.map((bid) => (
                            <span key={bid} className="badge badge--ok">
                              {formatBranchLabel(bid)}
                            </span>
                          ))
                        )}
                      </div>
                      <div>
                        <button
                          type="button"
                          className="btn btn--secondary"
                          style={{ fontSize: "0.78rem", padding: "0.3rem 0.65rem" }}
                          onClick={() => {
                            setDeptSearch("");
                            setDeptUser(u);
                          }}
                        >
                          Manage Department
                        </button>
                      </div>
                    </>
                  ) : (
                    <span className="muted" style={{ fontSize: "0.8rem" }}>
                      {u.role === "admin" ? "All platform access" : "Student account"}
                    </span>
                  )}
                </div>

                <div style={{ fontSize: "0.82rem", textAlign: "right" }}>
                  {perf ? (
                    <div className="stack" style={{ gap: "2px" }}>
                      <div>
                        {perf.sessionsCount} sess · {perf.uploadsCount} files ·{" "}
                        {perf.aiRequestsCount} AI
                      </div>
                      <div>
                        Errors:{" "}
                        <span className={perf.errorCount > 0 ? "badge badge--danger" : ""}>
                          {perf.errorCount}
                        </span>
                      </div>
                    </div>
                  ) : (
                    "—"
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {deptUser ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 23, 42, 0.58)",
            backdropFilter: "blur(4px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
            padding: "16px",
          }}
        >
          <div
            className="card stack"
            style={{
              width: "100%",
              maxWidth: "520px",
              maxHeight: "82vh",
              overflowY: "auto",
              padding: "22px",
            }}
          >
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <h2 className="card__title" style={{ margin: 0 }}>
                  {deptUser.role === "hod" ? "HOD" : "Teacher"} Department — {deptUser.name}
                </h2>
                <p className="muted" style={{ margin: "2px 0 0", fontSize: "0.82rem" }}>
                  {deptUser.email}
                </p>
              </div>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setDeptUser(null)}
              >
                Close
              </button>
            </div>

            <input
              type="text"
              className="input sc-input"
              placeholder="Search department or college (e.g. VVIT, CSE, ECE)..."
              value={deptSearch}
              onChange={(e) => setDeptSearch(e.target.value)}
            />

            <div className="stack" style={{ gap: "8px" }}>
              {modalBranches.map((b) => {
                const selectedIds =
                  deptUser.role === "hod"
                    ? deptUser.hodBranchIds
                    : (deptUser.teacherBranchIds ?? []);
                const granted = selectedIds.includes(b.id);
                const col = collegeById.get(b.collegeId);
                return (
                  <div
                    key={b.id}
                    className="list-item row"
                    style={{ justifyContent: "space-between", alignItems: "center", gap: "10px" }}
                  >
                    <div>
                      <strong>{b.name}</strong>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        {col ? `${col.name} (${col.code})` : b.code}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyDeptId === b.id}
                      className={`btn ${granted ? "sc-btn-primary" : "btn--secondary"}`}
                      onClick={() =>
                        deptUser.role === "hod"
                          ? void handleToggleHodBranch(deptUser, b.id)
                          : void handleToggleTeacherBranch(deptUser, b.id)
                      }
                    >
                      {busyDeptId === b.id ? "Saving..." : granted ? "Assigned ✓" : "Assign"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
