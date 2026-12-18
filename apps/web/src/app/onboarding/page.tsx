"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  StudentRegistrationPayload,
  TeacherAccessStatusPayload,
} from "@smartcampus/contracts";
import {
  createCustomInstitution,
  fetchCurrentUser,
  fetchOnboardingCatalog,
  fetchStudentRegistrationStatus,
  fetchTeacherAccessStatus,
  submitStudentRegistration,
  submitTeacherAccessRequest,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import { formatSemLabel, parseSemesterNumber } from "../../lib/semester";

type OnboardingRoleChoice = "student" | "teacher";

export default function OnboardingPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [studentReg, setStudentReg] = useState<StudentRegistrationPayload | null>(null);
  const [teacherStatus, setTeacherStatus] = useState<TeacherAccessStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Step-by-step wizard state
  const [step, setStep] = useState(0);
  const [roleChoice, setRoleChoice] = useState<OnboardingRoleChoice>("student");
  const [collegeId, setCollegeId] = useState("");
  const [universityId, setUniversityId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [rollNumber, setRollNumber] = useState("");
  const [collegeSearch, setCollegeSearch] = useState("");
  const [branchSearch, setBranchSearch] = useState("");
  const [customMode, setCustomMode] = useState(false);
  const [customCollegeName, setCustomCollegeName] = useState("");
  const [customCollegeKind, setCustomCollegeKind] = useState<
    "engineering" | "medical" | "multi" | "other"
  >("engineering");
  const [customBranchName, setCustomBranchName] = useState("");
  const [customSemesterNum, setCustomSemesterNum] = useState(1);
  const [stepCustomSemNum, setStepCustomSemNum] = useState("13");
  const [customSectionName, setCustomSectionName] = useState("");

  async function loadAll() {
    setLoading(true);
    const me = await fetchCurrentUser();
    if (!me.ok) {
      setUser(null);
      setLoading(false);
      return;
    }
    setUser(me.data.user);
    if (me.data.user.role === "teacher") {
      setRoleChoice("teacher");
    }

    const [catRes, stuRes, teaRes] = await Promise.all([
      fetchOnboardingCatalog(),
      fetchStudentRegistrationStatus(),
      fetchTeacherAccessStatus(),
    ]);
    if (catRes.ok) {
      setCatalog(catRes.data);
      const firstCollege = catRes.data.colleges[0];
      if (firstCollege) {
        setCollegeId((prev) => prev || firstCollege.id);
        setUniversityId((prev) => prev || firstCollege.universityId);
        const matchingBranch = catRes.data.branches.find((b) => b.collegeId === firstCollege.id);
        if (matchingBranch) {
          setBranchId((prev) => prev || matchingBranch.id);
        }
      } else {
        const firstBranch = catRes.data.branches[0];
        if (firstBranch) {
          setBranchId((prev) => prev || firstBranch.id);
        }
      }
    }
    if (stuRes.ok) setStudentReg(stuRes.data);
    if (teaRes.ok) setTeacherStatus(teaRes.data);
    setLoading(false);
  }

  useEffect(() => {
    void loadAll();
    const onRoleSync = () => void loadAll();
    window.addEventListener("sc-role-synced", onRoleSync);
    return () => window.removeEventListener("sc-role-synced", onRoleSync);
  }, []);

  const filteredColleges = useMemo(() => {
    const q = collegeSearch.trim().toLowerCase();
    const list = catalog?.colleges ?? [];
    const seen = new Set<string>();
    return list.filter((c) => {
      if (q && !c.name.toLowerCase().includes(q) && !c.code.toLowerCase().includes(q)) return false;
      const key = c.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [catalog, collegeSearch]);

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    const seen = new Set<string>();
    return (catalog?.branches ?? []).filter((b) => {
      if (collegeId && b.collegeId !== collegeId) return false;
      if (q && !b.name.toLowerCase().includes(q) && !b.code.toLowerCase().includes(q)) return false;
      const key = b.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [catalog, collegeId, branchSearch]);

  const filteredSemesters = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.semesters ?? []).filter((s) => {
      if (branchId && s.branchId !== branchId) return false;
      const key = s.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [catalog, branchId]);

  const filteredSections = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.sections ?? []).filter((sec) => {
      if (branchId && sec.branchId !== branchId) return false;
      if (semesterId && sec.semesterId !== semesterId) return false;
      const key = sec.name.trim().toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [catalog, branchId, semesterId]);

  function handleCollegeChange(nextCollegeId: string) {
    setCollegeId(nextCollegeId);
    const college = catalog?.colleges.find((c) => c.id === nextCollegeId);
    setUniversityId(college ? college.universityId : "");
    setBranchId("");
    setSemesterId("");
    setSectionId("");
  }

  useEffect(() => {
    if (!catalog || customMode) return;
    if (collegeId && !filteredColleges.some((c) => c.id === collegeId)) {
      if (filteredColleges.length === 1) {
        const only = filteredColleges[0]!;
        setCollegeId(only.id);
        setUniversityId(only.universityId);
      } else {
        setCollegeId("");
        setUniversityId("");
      }
      setBranchId("");
      setSemesterId("");
      setSectionId("");
    } else if (!collegeId && collegeSearch.trim() && filteredColleges.length === 1) {
      const only = filteredColleges[0]!;
      setCollegeId(only.id);
      setUniversityId(only.universityId);
      setBranchId("");
      setSemesterId("");
      setSectionId("");
    }
  }, [catalog, customMode, collegeId, collegeSearch, filteredColleges]);

  useEffect(() => {
    if (!catalog || customMode) return;
    if (branchId && !filteredBranches.some((b) => b.id === branchId)) {
      if (filteredBranches.length === 1) {
        setBranchId(filteredBranches[0]!.id);
      } else {
        setBranchId("");
      }
      setSemesterId("");
      setSectionId("");
    } else if (!branchId && branchSearch.trim() && filteredBranches.length === 1) {
      setBranchId(filteredBranches[0]!.id);
      setSemesterId("");
      setSectionId("");
    }
  }, [catalog, customMode, branchId, branchSearch, filteredBranches]);

  function handleSetupLater() {
    if (typeof window !== "undefined") {
      sessionStorage.setItem("sc_onboarding_deferred", "1");
    }
    router.push("/");
  }

  const totalSteps = roleChoice === "student" ? 5 : 4;
  const progressPct = Math.round(((step + 1) / totalSteps) * 100);

  function handleSkipStep() {
    setError(null);
    if (step + 1 < totalSteps) {
      setStep((prev) => prev + 1);
    } else {
      handleSetupLater();
    }
  }

  function handleNextStep() {
    setError(null);
    if (step === 1 && !collegeId) {
      setError("Please select your college or click Skip.");
      return;
    }
    if (step === 2 && !branchId) {
      setError("Please select your branch or click Skip.");
      return;
    }
    if (roleChoice === "student" && step === 3 && !semesterId) {
      setError("Please select your sem or click Skip.");
      return;
    }
    if (
      roleChoice === "student" &&
      step === 3 &&
      semesterId === "__custom__" &&
      (!Number.isFinite(Number.parseInt(stepCustomSemNum, 10)) ||
        Number.parseInt(stepCustomSemNum, 10) < 1 ||
        Number.parseInt(stepCustomSemNum, 10) > 99)
    ) {
      setError("Enter a valid custom sem number between 1 and 99.");
      return;
    }
    if (roleChoice === "student" && step === 3 && !sectionId) {
      setError("Please select your section or click Skip.");
      return;
    }
    if (
      roleChoice === "student" &&
      step === 3 &&
      sectionId === "__custom_section__" &&
      !customSectionName.trim()
    ) {
      setError("Enter a custom section name (e.g. C, D, AIML-A).");
      return;
    }
    setStep((prev) => Math.min(prev + 1, totalSteps - 1));
  }

  async function handleFinish(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);

    if (roleChoice === "teacher") {
      if (!branchId) {
        setError("Please select a branch before submitting.");
        return;
      }
      setSubmitting(true);
      const res = await submitTeacherAccessRequest(branchId);
      setSubmitting(false);
      if (!res.ok) {
        setError(res.error.message);
        return;
      }
      setMessage("Teacher registration completed! Your Teacher workspace and classes are ready.");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("sc-auth-changed"));
      }
      const teaRes = await fetchTeacherAccessStatus();
      if (teaRes.ok) setTeacherStatus(teaRes.data);
      return;
    }

    let resolvedSemesterId: string | undefined = semesterId || undefined;
    let resolvedSemesterNumber: number | undefined;
    if (semesterId.startsWith("__num__:")) {
      resolvedSemesterNumber = Number(semesterId.slice("__num__:".length));
      resolvedSemesterId = undefined;
    } else if (semesterId === "__custom__") {
      const parsed = Number.parseInt(stepCustomSemNum.trim(), 10);
      if (!Number.isFinite(parsed) || parsed < 1 || parsed > 99) {
        setError("Enter a valid custom sem number between 1 and 99.");
        return;
      }
      resolvedSemesterNumber = parsed;
      resolvedSemesterId = undefined;
    }

    let resolvedSectionId: string | undefined = sectionId || undefined;
    let resolvedSectionName: string | undefined;
    if (sectionId.startsWith("__sec__:")) {
      resolvedSectionName = sectionId.slice("__sec__:".length);
      resolvedSectionId = undefined;
    } else if (sectionId === "__custom_section__") {
      if (!customSectionName.trim()) {
        setError("Enter a valid custom section name.");
        return;
      }
      resolvedSectionName = customSectionName.trim();
      resolvedSectionId = undefined;
    }

    if (
      !universityId ||
      !collegeId ||
      !branchId ||
      (!resolvedSemesterId && !resolvedSemesterNumber) ||
      (!resolvedSectionId && !resolvedSectionName) ||
      !rollNumber.trim()
    ) {
      setError("Please complete all required student details (or click Setup later to go home).");
      return;
    }

    setSubmitting(true);
    const res = await submitStudentRegistration({
      universityId,
      collegeId,
      branchId,
      ...(resolvedSemesterId ? { semesterId: resolvedSemesterId } : {}),
      ...(resolvedSemesterNumber ? { semesterNumber: resolvedSemesterNumber } : {}),
      ...(resolvedSectionId ? { sectionId: resolvedSectionId } : {}),
      ...(resolvedSectionName ? { sectionName: resolvedSectionName } : {}),
      rollNumber: rollNumber.trim(),
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setStudentReg(res.data);
    sessionStorage.removeItem("sc_pending_teacher_choice");
    window.dispatchEvent(new Event("sc-auth-changed"));
    setMessage("Student registration completed.");
  }

  if (loading) {
    return <LoadingScreen message="Preparing your setup steps…" />;
  }

  if (!user) {
    return (
      <section className="card stack sc-enter">
        <h1 className="card__title">Sign in required</h1>
        <p className="muted">Sign in to complete your academic profile setup.</p>
        <div>
          <SignInButton next="/onboarding" label="Sign In to Continue" />
        </div>
      </section>
    );
  }

  const enrollment = studentReg?.enrollment ?? null;
  const hasCompletedSetup =
    enrollment !== null || (teacherStatus?.approvals?.length ?? 0) > 0 || user.role === "admin";

  return (
    <div className="stack" style={{ maxWidth: "680px", margin: "0 auto" }}>
      <section className="card sc-enter">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div className="row" style={{ alignItems: "center" }}>
            {user.photoUrl ? (
              <img
                className="avatar"
                src={user.photoUrl}
                alt={user.name}
                referrerPolicy="no-referrer"
              />
            ) : null}
            <div>
              <strong style={{ fontSize: "1.05rem" }}>Welcome, {user.name}</strong>
              <div className="muted" style={{ fontSize: "0.86rem" }}>
                {user.email}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn--secondary" onClick={handleSetupLater}>
            Setup later
          </button>
        </div>
      </section>

      {hasCompletedSetup && (
        <section className="card stack sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <h2 className="card__title" style={{ margin: 0 }}>
              Account Setup Status
            </h2>
            <span className="badge badge--ok">
              {enrollment ? enrollment.verificationStatus : "Completed"}
            </span>
          </div>
          {enrollment && (
            <p className="muted" style={{ margin: 0 }}>
              Roll Number: <strong>{studentReg?.profile?.rollNumber}</strong> · Verification:{" "}
              <strong>{enrollment.verificationStatus}</strong>
            </p>
          )}
          {teacherStatus && teacherStatus.approvals.length > 0 && (
            <div className="stack" style={{ gap: "0.4rem" }}>
              {teacherStatus.approvals.map((a) => {
                const branchObj = catalog?.branches.find((b) => b.id === a.branchId);
                const collegeObj = branchObj
                  ? catalog?.colleges.find((c) => c.id === branchObj.collegeId)
                  : undefined;
                const deptName = branchObj?.name ?? "the relevant department";
                const colName = collegeObj?.name ?? "the relevant college";
                return (
                  <div
                    key={a.id}
                    className="list-item row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "0.75rem",
                    }}
                  >
                    <span>
                      Approved for {deptName} of {colName}.
                    </span>
                    <span className="badge badge--ok">{a.status}</span>
                  </div>
                );
              })}
            </div>
          )}
          <div className="row">
            <Link className="btn sc-btn-primary" href="/classes">
              Go to Classes
            </Link>
            <Link className="btn btn--secondary" href="/">
              Go to Home Dashboard
            </Link>
          </div>
        </section>
      )}

      {!hasCompletedSetup && (
        <section className="card stack sc-wizard-card sc-enter">
          <div className="stack" style={{ gap: "0.4rem" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <span className="muted" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
                Step {step + 1} of {totalSteps}
              </span>
              <span className="muted" style={{ fontSize: "0.82rem" }}>
                {progressPct}%
              </span>
            </div>
            <div
              className="sc-progress-track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progressPct}
            >
              <div className="sc-progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
          </div>

          <form className="stack sc-step-enter" key={step} onSubmit={handleFinish}>
            {step === 0 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  How will you use SmartCampus AI?
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  Choose your role so we can tailor your schedule, notes, and approvals.
                </p>
                <div className="grid-2">
                  <button
                    type="button"
                    className={`sc-choice-card ${roleChoice === "student" ? "is-selected" : ""}`}
                    onClick={() => {
                      setRoleChoice("student");
                      if (typeof window !== "undefined") {
                        sessionStorage.removeItem("sc_pending_teacher_choice");
                        window.dispatchEvent(new Event("sc-auth-changed"));
                      }
                    }}
                  >
                    <strong>Student</strong>
                    <span className="muted" style={{ fontSize: "0.84rem" }}>
                      View live schedule, notes library, exams, and assignment deadlines.
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`sc-choice-card ${roleChoice === "teacher" ? "is-selected" : ""}`}
                    onClick={() => {
                      setRoleChoice("teacher");
                      if (typeof window !== "undefined") {
                        sessionStorage.setItem("sc_pending_teacher_choice", "1");
                        window.dispatchEvent(new Event("sc-auth-changed"));
                      }
                    }}
                  >
                    <strong>Teacher / Faculty</strong>
                    <span className="muted" style={{ fontSize: "0.84rem" }}>
                      Upload course notes, publish events, and verify student enrollments.
                    </span>
                  </button>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  Which college or university are you in?
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  Search or select from Indian degree colleges &amp; universities, or add your own.
                </p>

                {!customMode ? (
                  <>
                    <input
                      type="text"
                      className="input sc-input"
                      placeholder="Type to search college or university (e.g. Vijay Vittala, IIT, AIIMS, RVCE)..."
                      value={collegeSearch}
                      onChange={(e) => setCollegeSearch(e.target.value)}
                    />
                    <select
                      className="select sc-input"
                      value={collegeId}
                      onChange={(e) => handleCollegeChange(e.target.value)}
                    >
                      <option value="">Select college / university…</option>
                      {filteredColleges.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setCustomCollegeName(collegeSearch);
                        setCustomMode(true);
                      }}
                    >
                      + Not listed? Add custom college / university
                    </button>
                  </>
                ) : (
                  <div className="card stack" style={{ background: "rgba(99, 102, 241, 0.06)" }}>
                    <label className="sc-field">
                      <span className="sc-field__label">Institution Name</span>
                      <input
                        type="text"
                        className="input sc-input"
                        placeholder="e.g. Vijay Vittala Institute of Technology"
                        value={customCollegeName}
                        onChange={(e) => setCustomCollegeName(e.target.value)}
                      />
                    </label>
                    <label className="sc-field">
                      <span className="sc-field__label">Institution Type</span>
                      <select
                        className="select sc-input"
                        value={customCollegeKind}
                        onChange={(e) =>
                          setCustomCollegeKind(
                            e.target.value as "engineering" | "medical" | "multi" | "other",
                          )
                        }
                      >
                        <option value="engineering">Engineering College</option>
                        <option value="medical">Medical / Health Sciences</option>
                        <option value="multi">University / Multi-Stream</option>
                        <option value="other">Other Degree College</option>
                      </select>
                    </label>
                    <label className="sc-field">
                      <span className="sc-field__label">Branch / Degree Stream</span>
                      <input
                        type="text"
                        className="input sc-input"
                        placeholder="e.g. Computer Science & Engineering, MBBS, B.Com"
                        value={customBranchName}
                        onChange={(e) => setCustomBranchName(e.target.value)}
                      />
                    </label>
                    <label className="sc-field">
                      <span className="sc-field__label">Sem Number</span>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        className="input sc-input"
                        value={customSemesterNum}
                        onChange={(e) => setCustomSemesterNum(Number(e.target.value) || 1)}
                      />
                    </label>
                    <div className="row" style={{ gap: "8px" }}>
                      <button
                        type="button"
                        className="btn sc-btn-primary"
                        disabled={
                          submitting || !customCollegeName.trim() || !customBranchName.trim()
                        }
                        onClick={async () => {
                          setError(null);
                          setSubmitting(true);
                          const res = await createCustomInstitution({
                            collegeName: customCollegeName.trim(),
                            kind: customCollegeKind,
                            branchName: customBranchName.trim(),
                            semesterNumber: customSemesterNum,
                          });
                          setSubmitting(false);
                          if (!res.ok) {
                            setError(res.error.message);
                            return;
                          }
                          await loadAll();
                          setCollegeSearch("");
                          setBranchSearch("");
                          setUniversityId(res.data.university.id);
                          setCollegeId(res.data.college.id);
                          setBranchId(res.data.branch.id);
                          setSemesterId(res.data.semester.id);
                          setSectionId(res.data.section.id);
                          setCustomMode(false);
                          setMessage(`Added ${res.data.college.name} — ${res.data.branch.name}`);
                        }}
                      >
                        Save Institution & Select
                      </button>
                      <button type="button" className="btn" onClick={() => setCustomMode(false)}>
                        Back to list
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 2 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  Select your branch
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  Choose your branch or stream.
                </p>
                <input
                  type="text"
                  className="input sc-input"
                  placeholder="Type to search branch (e.g. CSE, ECE, MBBS, B.Com, BCA)..."
                  value={branchSearch}
                  onChange={(e) => setBranchSearch(e.target.value)}
                />
                <select
                  className="select sc-input"
                  value={branchId}
                  onChange={(e) => {
                    setBranchId(e.target.value);
                    setSemesterId("");
                    setSectionId("");
                  }}
                >
                  <option value="">Select branch…</option>
                  {filteredBranches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {roleChoice === "student" && step === 3 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  Which sem and section?
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  Pick your current sem and section for live class tracking.
                </p>
                <label className="sc-field">
                  <span className="sc-field__label">Sem</span>
                  <select
                    className="select sc-input"
                    value={semesterId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSemesterId(val);
                      if (val === "__custom__" || val.startsWith("__num__:")) {
                        setSectionId("__sec__:A");
                      } else {
                        setSectionId("");
                      }
                    }}
                  >
                    <option value="">Select sem…</option>
                    {Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => {
                      const match = filteredSemesters.find((s) => parseSemesterNumber(s) === num);
                      return (
                        <option
                          key={`onboarding-sem-${num}`}
                          value={match ? match.id : `__num__:${num}`}
                        >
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
                      aria-label="Custom sem number"
                      placeholder="Enter sem # (e.g. 13)"
                      value={stepCustomSemNum}
                      onChange={(e) => setStepCustomSemNum(e.target.value)}
                    />
                  </label>
                )}
                <label className="sc-field">
                  <span className="sc-field__label">Section</span>
                  <select
                    className="select sc-input"
                    value={sectionId}
                    onChange={(e) => setSectionId(e.target.value)}
                  >
                    <option value="">Select section…</option>
                    {filteredSections.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {sec.name}
                      </option>
                    ))}
                    {semesterId && filteredSections.length === 0 && (
                      <>
                        <option value="__sec__:A">A</option>
                        <option value="__sec__:B">B</option>
                        <option value="__sec__:C">C</option>
                      </>
                    )}
                    <option value="__custom_section__">Custom section…</option>
                  </select>
                </label>
                {sectionId === "__custom_section__" && (
                  <label className="sc-field">
                    <span className="sc-field__label">Custom Section Name</span>
                    <input
                      type="text"
                      maxLength={20}
                      className="input sc-input"
                      aria-label="Custom section name"
                      placeholder="Enter section (e.g. C, D, AIML-A)"
                      value={customSectionName}
                      onChange={(e) => setCustomSectionName(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}

            {roleChoice === "student" && step === 4 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  What is your roll number?
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  Your teacher will verify your roll number to activate full class access.
                </p>
                <input
                  className="input sc-input"
                  placeholder="e.g. 22CS045"
                  value={rollNumber}
                  onChange={(e) => setRollNumber(e.target.value)}
                />
              </div>
            )}

            {roleChoice === "teacher" && step === 3 && (
              <div className="stack">
                <h1 className="card__title" style={{ margin: 0 }}>
                  Request faculty branch access
                </h1>
                <p className="muted" style={{ margin: 0 }}>
                  We&apos;ll send your request to the Head of Department for your selected branch.
                </p>
                <div className="list-item">
                  <strong>Selected Branch:</strong>{" "}
                  <span>
                    {filteredBranches.find((b) => b.id === branchId)?.name ?? "Not selected"}
                  </span>
                </div>
              </div>
            )}

            {error && <div className="sc-alert sc-alert--error">{error}</div>}
            {message && <div className="sc-alert sc-alert--success">{message}</div>}

            <div
              className="row"
              style={{ justifyContent: "space-between", alignItems: "center", marginTop: "0.5rem" }}
            >
              <div className="row">
                {step > 0 && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => {
                      setError(null);
                      setStep((prev) => Math.max(0, prev - 1));
                    }}
                  >
                    Back
                  </button>
                )}
                <button type="button" className="btn btn--secondary" onClick={handleSkipStep}>
                  Skip
                </button>
              </div>

              <div className="row">
                {step + 1 < totalSteps ? (
                  <button type="button" className="btn sc-btn-primary" onClick={handleNextStep}>
                    Continue
                  </button>
                ) : (
                  <button type="submit" className="btn sc-btn-primary" disabled={submitting}>
                    {submitting ? <span className="sc-btn-spinner" aria-hidden="true" /> : null}
                    {submitting ? "Submitting…" : "Finish Setup"}
                  </button>
                )}
              </div>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
