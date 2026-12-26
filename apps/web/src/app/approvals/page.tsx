"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AuthenticatedUser,
  PendingStudentVerificationItem,
  PendingTeacherApprovalItem,
} from "@smartcampus/contracts";
import {
  approveTeacherRequest,
  fetchCurrentUser,
  fetchPendingStudentVerifications,
  fetchPendingTeacherApprovals,
  fetchStudentVerificationDirectory,
  rejectStudentEnrollment,
  rejectTeacherRequest,
  verifyStudentAccount,
  verifyStudentEnrollment,
  type StudentVerificationDirectoryItem,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";

export default function ApprovalsPage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [students, setStudents] = useState<PendingStudentVerificationItem[]>([]);
  const [directoryStudents, setDirectoryStudents] = useState<StudentVerificationDirectoryItem[]>(
    [],
  );
  const [teachers, setTeachers] = useState<PendingTeacherApprovalItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);

  const loadQueues = useCallback(async () => {
    setLoading(true);
    setError(null);
    const me = await fetchCurrentUser();
    if (!mountedRef.current) return;
    if (!me.ok) {
      setUser(null);
      setLoading(false);
      return;
    }
    setUser(me.data.user);

    const role = me.data.user.role;
    if (role === "teacher" || role === "admin") {
      const stuRes = await fetchPendingStudentVerifications();
      if (!mountedRef.current) return;
      if (stuRes.ok) setStudents(stuRes.data.items);
    }
    if (role === "admin") {
      const [teaRes, dirRes] = await Promise.all([
        fetchPendingTeacherApprovals(),
        fetchStudentVerificationDirectory(),
      ]);
      if (!mountedRef.current) return;
      if (teaRes.ok) setTeachers(teaRes.data.items);
      if (dirRes.ok) setDirectoryStudents(dirRes.data.items);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    void loadQueues();
    const onRoleSync = () => void loadQueues();
    window.addEventListener("sc-role-synced", onRoleSync);
    return () => {
      mountedRef.current = false;
      window.removeEventListener("sc-role-synced", onRoleSync);
    };
  }, [loadQueues]);

  async function handleVerifyStudent(enrollmentId: string) {
    setError(null);
    const res = await verifyStudentEnrollment(enrollmentId);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadQueues();
  }

  async function handleVerifyStudentAccount(studentId: string) {
    setError(null);
    const res = await verifyStudentAccount(studentId);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadQueues();
  }

  async function handleRejectStudent(enrollmentId: string) {
    setError(null);
    const res = await rejectStudentEnrollment(enrollmentId, "Rejected during verification");
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadQueues();
  }

  async function handleApproveTeacher(approvalId: string) {
    setError(null);
    const res = await approveTeacherRequest(approvalId);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadQueues();
  }

  async function handleRejectTeacher(approvalId: string) {
    setError(null);
    const res = await rejectTeacherRequest(approvalId, "Rejected by Admin");
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    await loadQueues();
  }

  if (loading) {
    return <LoadingScreen message="Loading pending approvals…" />;
  }

  if (!user) {
    return (
      <section className="card">
        <h1 className="card__title">Sign in required</h1>
        <p className="muted">Use the Sign In button in the top-right corner to continue.</p>
      </section>
    );
  }

  if (user.role === "student") {
    return (
      <section className="card">
        <h1 className="card__title">Approvals</h1>
        <p className="muted">Your account does not have approval permissions.</p>
      </section>
    );
  }

  return (
    <div className="stack">
      {error ? <p className="error-text">{error}</p> : null}

      <section className="card stack">
        <h1 className="card__title">Pending Student Verifications</h1>
        {students.length === 0 ? (
          <p className="muted">No pending student verification requests.</p>
        ) : (
          <div className="w-full overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Roll Number</th>
                  <th>Class</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s) => (
                  <tr key={s.enrollmentId}>
                    <td>
                      <div>{s.studentName}</div>
                      <div className="muted">{s.studentEmail}</div>
                    </td>
                    <td>{s.rollNumber ?? "—"}</td>
                    <td>
                      {s.branchName} · {s.semesterName} · {s.sectionName}
                    </td>
                    <td>
                      <div className="row">
                        <button
                          type="button"
                          className="btn"
                          onClick={() => handleVerifyStudent(s.enrollmentId)}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn btn--danger"
                          onClick={() => handleRejectStudent(s.enrollmentId)}
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {user.role === "admin" && (
        <section className="card stack">
          <h2 className="card__title">
            Student Verification Directory ({user.role.toUpperCase()})
          </h2>
          <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
            Verify or re-approve student accounts and rejected enrollments directly.
          </p>
          {directoryStudents.length === 0 ? (
            <p className="muted">All active students in your scope are verified.</p>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Roll Number</th>
                    <th>Branch / Class</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {directoryStudents.map((s) => (
                    <tr key={s.studentId}>
                      <td>
                        <div>{s.studentName}</div>
                        <div className="muted">{s.studentEmail}</div>
                      </td>
                      <td>{s.rollNumber ?? "—"}</td>
                      <td>
                        {s.branchName ?? "Unassigned"}
                        {s.semesterName ? ` · ${s.semesterName}` : ""}
                        {s.sectionName ? ` · ${s.sectionName}` : ""}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            s.verificationStatus === "rejected"
                              ? "badge--rejected"
                              : "badge--pending"
                          }`}
                        >
                          {s.verificationStatus}
                        </span>
                      </td>
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            className="btn sc-btn-primary"
                            onClick={() => handleVerifyStudentAccount(s.studentId)}
                          >
                            Verify Student
                          </button>
                          {s.enrollmentId && s.verificationStatus !== "rejected" ? (
                            <button
                              type="button"
                              className="btn btn--danger"
                              onClick={() => handleRejectStudent(s.enrollmentId!)}
                            >
                              Reject
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {user.role === "admin" && (
        <section className="card stack">
          <h2 className="card__title">Pending Teacher Requests</h2>
          {teachers.length === 0 ? (
            <p className="muted">No pending teacher requests in your scope.</p>
          ) : (
            <div className="w-full overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>Teacher</th>
                    <th>Branch</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {teachers.map((t) => (
                    <tr key={t.approvalId}>
                      <td>
                        <div>{t.teacherName}</div>
                        <div className="muted">{t.teacherEmail}</div>
                      </td>
                      <td>{t.branchName}</td>
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            className="btn"
                            onClick={() => handleApproveTeacher(t.approvalId)}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn--danger"
                            onClick={() => handleRejectTeacher(t.approvalId)}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
