"use client";

import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import type { AcademicCatalogPayload, UserProfileDetailPayload } from "@smartcampus/contracts";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import { TiltCard } from "../../components/TiltCard";
import {
  fetchCurrentUser,
  fetchOnboardingCatalog,
  fetchUserProfile,
  getProfileOverride,
  leaveClassMembership,
  setProfileOverride,
  updateUserProfile,
} from "../../lib/api";
import { useParallax } from "../../lib/useParallax";
import { useContainerReveal } from "../../lib/useReveal";

function resizeImageToDataUrl(file: File): Promise<string> {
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
          reject(new Error("Canvas not supported."));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const BUILTIN_SEMESTERS = Array.from({ length: 12 }, (_, idx) => `Sem ${idx + 1}`);

export default function ProfilePage() {
  const [detail, setDetail] = useState<UserProfileDetailPayload | null>(null);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [collegeName, setCollegeName] = useState("SmartCampus Institute of Technology");
  const [departmentName, setDepartmentName] = useState("AIML");
  const [semesterLabel, setSemesterLabel] = useState("Sem 3");
  const [customSemMode, setCustomSemMode] = useState(false);
  const [customSemInput, setCustomSemInput] = useState("13");
  const [batchYear, setBatchYear] = useState("2026");
  const [tag, setTag] = useState("");
  const [bio, setBio] = useState("");
  const [githubUrl, setGithubUrl] = useState("");
  const [linkedinUrl, setLinkedinUrl] = useState("");
  const [isProfilePublic, setIsProfilePublic] = useState(true);

  const [editAcademic, setEditAcademic] = useState(false);
  const [universityId, setUniversityId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [branchId, setBranchId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [rollNumber, setRollNumber] = useState("");

  // Teacher teaching preferences (Subjects You Teach & taught classes)
  const [teachingSubjects, setTeachingSubjects] = useState<string[]>([]);
  const [subjectDraft, setSubjectDraft] = useState("");
  const [teachingClassIds, setTeachingClassIds] = useState<string[]>([]);
  const [teachingClassesCustom, setTeachingClassesCustom] = useState(false);
  const [savingTeaching, setSavingTeaching] = useState(false);

  const containerRef = useContainerReveal(loading);
  const parallaxRef = useParallax<HTMLDivElement>();

  async function loadProfile() {
    setLoading(true);
    setError(null);
    const [profRes, catRes] = await Promise.all([fetchUserProfile(), fetchOnboardingCatalog()]);
    if (!profRes.ok) {
      const meRes = await fetchCurrentUser();
      if (!meRes.ok) {
        setDetail(null);
        setLoading(false);
        return;
      }
      const u = meRes.data.user;
      const previewDetail: UserProfileDetailPayload = {
        user: {
          ...u,
          createdAt: new Date().toISOString(),
          isProfilePublic: u.isProfilePublic !== false,
          tag: u.tag ?? null,
          bio: u.bio ?? null,
          githubUrl: u.githubUrl ?? null,
          linkedinUrl: u.linkedinUrl ?? null,
        },
        academic: null,
        classMembership: null,
        locks: {
          canEditAcademic: false,
          academicLockReason: null,
          academicGraceEndsAt: null,
          canLeaveClass: false,
          classLeaveLockReason: null,
          classGraceEndsAt: null,
          classLockUntil: null,
        },
      };
      setDetail(previewDetail);
      const ov = getProfileOverride(u.id);
      setName(u.name);
      setPhotoUrl(u.photoUrl ?? "");
      setCollegeName(ov?.college ?? "SmartCampus Institute of Technology");
      setDepartmentName(ov?.department ?? "AIML");
      const loadedSem = ov?.semester ?? "Sem 3";
      if ((BUILTIN_SEMESTERS as readonly string[]).includes(loadedSem)) {
        setCustomSemMode(false);
        setSemesterLabel(loadedSem);
      } else {
        setCustomSemMode(true);
        setCustomSemInput(loadedSem.replace(/\D+/g, "") || "13");
        setSemesterLabel(loadedSem);
      }
      setBatchYear(ov?.batchYear ?? "2026");
      setTag(u.tag ?? "");
      setBio(ov?.bio ?? u.bio ?? "");
      setGithubUrl(ov?.githubUrl ?? u.githubUrl ?? "");
      setLinkedinUrl(u.linkedinUrl ?? "");
      setIsProfilePublic(u.isProfilePublic !== false);
      setLoading(false);
      return;
    }
    const d = profRes.data;
    const ov = getProfileOverride(d.user.id);
    setDetail(d);
    setName(d.user.name);
    setPhotoUrl(d.user.photoUrl ?? "");
    setCollegeName(d.academic?.collegeName ?? ov?.college ?? "SmartCampus Institute of Technology");
    setDepartmentName(d.academic?.branchName ?? ov?.department ?? "AIML");
    const dbSem = ov?.semester ?? "Sem 3";
    if ((BUILTIN_SEMESTERS as readonly string[]).includes(dbSem)) {
      setCustomSemMode(false);
      setSemesterLabel(dbSem);
    } else {
      setCustomSemMode(true);
      setCustomSemInput(dbSem.replace(/\D+/g, "") || "13");
      setSemesterLabel(dbSem);
    }
    setTag(d.user.tag ?? "");
    setBio(d.user.bio ?? "");
    setGithubUrl(d.user.githubUrl ?? "");
    setLinkedinUrl(d.user.linkedinUrl ?? "");
    setIsProfilePublic(d.user.isProfilePublic !== false);

    if (d.academic) {
      setUniversityId(d.academic.universityId);
      setCollegeId(d.academic.collegeId);
      setBranchId(d.academic.branchId);
      setSemesterId(d.academic.semesterId ?? "");
      setSectionId(d.academic.sectionId ?? "");
      setRollNumber(d.academic.rollNumber);
    }
    if (d.user.role === "teacher") {
      const prefs = d.teachingPreferences;
      const allIds = (d.availableClasses ?? []).map((c) => c.id);
      setTeachingSubjects(prefs ? [...prefs.subjects] : []);
      setTeachingClassesCustom(Boolean(prefs?.classesCustomized));
      setTeachingClassIds(prefs?.classesCustomized ? [...prefs.classIds] : allIds);
    }
    if (catRes.ok) {
      setCatalog(catRes.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  const filteredColleges = useMemo(
    () => (catalog?.colleges ?? []).filter((c) => !universityId || c.universityId === universityId),
    [catalog, universityId],
  );
  const filteredBranches = useMemo(
    () => (catalog?.branches ?? []).filter((b) => !collegeId || b.collegeId === collegeId),
    [catalog, collegeId],
  );
  const filteredSemesters = useMemo(
    () => (catalog?.semesters ?? []).filter((s) => !branchId || s.branchId === branchId),
    [catalog, branchId],
  );
  const filteredSections = useMemo(
    () =>
      (catalog?.sections ?? []).filter(
        (sec) =>
          (!branchId || sec.branchId === branchId) &&
          (!semesterId || sec.semesterId === semesterId),
      ),
    [catalog, branchId, semesterId],
  );

  if (loading) return <LoadingScreen message="Loading profile..." />;

  if (!detail) {
    return (
      <div className="card stack">
        <h1 className="page-title">Profile</h1>
        <p className="muted">Sign in to view and customize your profile.</p>
        <div>
          <SignInButton next="/profile" label="Sign In to Continue" />
        </div>
      </div>
    );
  }

  async function handlePhotoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setPhotoUrl(dataUrl);
      setNotice("Profile image ready. Click Save Profile to apply.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process image.");
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const payload: Parameters<typeof updateUserProfile>[0] = {
      name: name.trim(),
      photoUrl: photoUrl.trim() || null,
      tag: tag.trim() || null,
      bio: bio.trim() || null,
      githubUrl: githubUrl.trim() || null,
      linkedinUrl: linkedinUrl.trim() || null,
      isProfilePublic,
    };

    if (detail?.user.id.startsWith("preview-")) {
      const nextName = name.trim() || detail.user.name;
      const nextPhoto = photoUrl.trim() || null;
      setProfileOverride(detail.user.id, {
        name: nextName,
        photoUrl: nextPhoto,
        college: collegeName.trim(),
        department: departmentName,
        semester: semesterLabel,
        batchYear,
        githubUrl: githubUrl.trim() || null,
        bio: bio.trim() || null,
      });
      setDetail({
        ...detail,
        user: {
          ...detail.user,
          name: nextName,
          photoUrl: nextPhoto,
          tag: tag.trim() || null,
          bio: bio.trim() || null,
          githubUrl: githubUrl.trim() || null,
          linkedinUrl: linkedinUrl.trim() || null,
          isProfilePublic,
        },
      });
      setSaving(false);
      setNotice("Profile updated.");
      return;
    }

    const res = await updateUserProfile(payload);
    setSaving(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setProfileOverride(res.data.user.id, {
      name: res.data.user.name,
      photoUrl: res.data.user.photoUrl,
      college: collegeName.trim(),
      department: departmentName,
      semester: semesterLabel,
      batchYear,
    });
    setDetail(res.data);
    setNotice("Profile updated successfully.");
    window.dispatchEvent(new Event("sc-auth-changed"));
  }

  async function handleSaveAcademic() {
    if (!detail?.locks.canEditAcademic) return;
    if (
      !universityId ||
      !collegeId ||
      !branchId ||
      !semesterId ||
      !sectionId ||
      !rollNumber.trim()
    ) {
      setError("Please complete all academic fields before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    setNotice(null);

    const res = await updateUserProfile({
      academic: {
        universityId,
        collegeId,
        branchId,
        semesterId,
        sectionId,
        rollNumber: rollNumber.trim(),
      },
    });
    setSaving(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setDetail(res.data);
    setEditAcademic(false);
    setNotice("Academic details updated successfully.");
    window.dispatchEvent(new Event("sc-auth-changed"));
  }

  async function handleLeaveClass() {
    if (!detail?.classMembership) return;
    setError(null);
    setNotice(null);
    const res = await leaveClassMembership(detail.classMembership.classId);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setNotice(`You left ${detail.classMembership.className}.`);
    await loadProfile();
    window.dispatchEvent(new Event("sc-auth-changed"));
  }

  function handleAddTeachingSubject() {
    const clean = subjectDraft.trim();
    if (!clean) return;
    if (teachingSubjects.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSubjectDraft("");
      return;
    }
    setTeachingSubjects([...teachingSubjects, clean]);
    setSubjectDraft("");
  }

  function handleToggleTeachingClass(classId: string) {
    const allIds = (detail?.availableClasses ?? []).map((c) => c.id);
    const current = new Set(teachingClassesCustom ? teachingClassIds : allIds);
    if (current.has(classId)) {
      current.delete(classId);
    } else {
      current.add(classId);
    }
    const nextIds = allIds.filter((id) => current.has(id));
    setTeachingClassIds(nextIds);
    setTeachingClassesCustom(nextIds.length !== allIds.length);
  }

  async function handleSaveTeachingPreferences() {
    if (!detail) return;
    setSavingTeaching(true);
    setError(null);
    setNotice(null);
    const pendingSubject = subjectDraft.trim();
    const subjectsToSave =
      pendingSubject &&
      !teachingSubjects.some((s) => s.toLowerCase() === pendingSubject.toLowerCase())
        ? [...teachingSubjects, pendingSubject]
        : teachingSubjects;
    if (pendingSubject) {
      setTeachingSubjects(subjectsToSave);
      setSubjectDraft("");
    }
    const res = await updateUserProfile({
      teachingPreferences: {
        subjects: subjectsToSave,
        classIds: teachingClassIds,
        classesCustomized: teachingClassesCustom,
      },
    });
    setSavingTeaching(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setDetail(res.data);
    setNotice("Teaching subjects and classes saved.");
  }

  return (
    <div className="stack" ref={containerRef}>
      <div ref={parallaxRef} className="sc-parallax">
        <TiltCard className="card stack sc-enter">
          <div
            className="row sc-tilt__layer"
            style={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <div>
              <h1 className="page-title" style={{ margin: 0 }}>
                My Profile
              </h1>
              <p className="muted" style={{ margin: "0.25rem 0 0" }}>
                Customize your avatar/logo, tag, bio, optional social links, and privacy settings.
              </p>
            </div>
            <span className="badge badge--ok">{detail.user.role.toUpperCase()}</span>
          </div>
        </TiltCard>
      </div>

      <section className="card stack sc-enter sc-enter--d1">
        {error && <div className="alert alert--error">{error}</div>}
        {notice && <div className="alert alert--ok">{notice}</div>}

        <form className="stack" onSubmit={(e) => void handleSave(e)}>
          <div className="row" style={{ alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            {photoUrl ? (
              <img
                src={photoUrl}
                alt={name || detail.user.name}
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: "50%",
                  objectFit: "cover",
                  border: "2px solid var(--border, #d8dee6)",
                }}
              />
            ) : (
              <div
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: "50%",
                  display: "grid",
                  placeItems: "center",
                  fontWeight: 700,
                  fontSize: "1.4rem",
                  background: "rgba(26, 115, 232, 0.12)",
                  color: "#1a73e8",
                }}
              >
                {(name || detail.user.name).slice(0, 1).toUpperCase()}
              </div>
            )}
            <div className="stack" style={{ gap: "0.4rem" }}>
              <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
                <label className="btn btn--secondary" style={{ cursor: "pointer" }}>
                  Upload Image / Logo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    style={{ display: "none" }}
                    onChange={(e) => void handlePhotoUpload(e)}
                  />
                </label>
                {photoUrl && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => setPhotoUrl("")}
                  >
                    Remove Photo
                  </button>
                )}
              </div>
              <span className="muted" style={{ fontSize: "0.8rem" }}>
                Or paste an image URL below (PNG, JPG, WebP, GIF).
              </span>
            </div>
          </div>

          <div className="grid-2">
            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Profile Name</span>
              <input
                className="input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                maxLength={120}
              />
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Profile Email</span>
              <input className="input" value={detail.user.email} disabled />
            </label>

            {(detail.user.role === "student" ||
              detail.user.role === "cr" ||
              detail.user.role === "teacher") && (
              <>
                <label className="stack" style={{ gap: "0.3rem" }}>
                  <span>College</span>
                  <input
                    className="input"
                    value={collegeName}
                    onChange={(e) => setCollegeName(e.target.value)}
                    placeholder="Your college name"
                  />
                </label>

                <label className="stack" style={{ gap: "0.3rem" }}>
                  <span>Department</span>
                  <select
                    className="input"
                    value={departmentName}
                    onChange={(e) => setDepartmentName(e.target.value)}
                  >
                    {["AIML", "DSA", "CSE", "ECE", "EEE", "MECH", "CIVIL"].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="stack" style={{ gap: "0.3rem" }}>
                  <span>Semester</span>
                  <select
                    className="input"
                    value={customSemMode ? "__custom__" : semesterLabel}
                    onChange={(e) => {
                      if (e.target.value === "__custom__") {
                        setCustomSemMode(true);
                        const num = Math.max(1, Number.parseInt(customSemInput || "13", 10) || 13);
                        setSemesterLabel(`Sem ${num}`);
                      } else {
                        setCustomSemMode(false);
                        setSemesterLabel(e.target.value);
                      }
                    }}
                  >
                    {BUILTIN_SEMESTERS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                    <option value="__custom__">Custom…</option>
                  </select>
                  {customSemMode && (
                    <input
                      type="number"
                      min={1}
                      max={99}
                      step={1}
                      className="input"
                      aria-label="Custom semester number"
                      placeholder="Enter semester # (e.g. 13)"
                      value={customSemInput}
                      onChange={(e) => {
                        setCustomSemInput(e.target.value);
                        const num = Number.parseInt(e.target.value, 10);
                        if (Number.isFinite(num) && num >= 1 && num <= 99) {
                          setSemesterLabel(`Sem ${num}`);
                        }
                      }}
                    />
                  )}
                </label>

                <label className="stack" style={{ gap: "0.3rem" }}>
                  <span>Academic Year / Batch</span>
                  <select
                    className="input"
                    value={batchYear}
                    onChange={(e) => setBatchYear(e.target.value)}
                  >
                    {["2024", "2025", "2026", "2027", "2028"].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>GitHub Account Link (optional)</span>
              <input
                className="input"
                type="url"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                placeholder="https://github.com/username"
              />
            </label>
          </div>

          <label className="stack" style={{ gap: "0.3rem" }}>
            <span>Bio (optional)</span>
            <textarea
              className="input"
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Write a short bio about yourself..."
              maxLength={500}
            />
          </label>

          <div
            className="row"
            style={{
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <div>
              <strong style={{ fontSize: "0.92rem" }}>Profile Visibility</strong>
              <div className="muted" style={{ fontSize: "0.8rem" }}>
                {isProfilePublic
                  ? "Public: Anyone in your classes can view your profile."
                  : "Private: Hidden from classmates; visible only to your Teacher and Admin."}
              </div>
            </div>
            <div className="row" style={{ gap: "0.45rem" }}>
              <button
                type="button"
                className={`btn ${isProfilePublic ? "sc-btn-primary" : "btn--secondary"}`}
                onClick={() => setIsProfilePublic(true)}
              >
                Public
              </button>
              <button
                type="button"
                className={`btn ${!isProfilePublic ? "sc-btn-primary" : "btn--secondary"}`}
                onClick={() => setIsProfilePublic(false)}
              >
                Private
              </button>
            </div>
          </div>

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn sc-btn-primary" type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Profile"}
            </button>
          </div>
        </form>
      </section>

      {detail.user.role === "teacher" && (
        <section id="teaching" className="card stack sc-reveal">
          <div
            className="row"
            style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
          >
            <div>
              <h2 className="card__title" style={{ margin: 0 }}>
                Subjects You Teach
              </h2>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.84rem" }}>
                Select subjects and classes used for Auto Arrange in Schedule.
              </p>
            </div>
            <span className="badge badge--ok">
              {teachingSubjects.length} {teachingSubjects.length === 1 ? "subject" : "subjects"}
            </span>
          </div>

          <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
            <input
              type="text"
              className="input sc-input"
              style={{ flex: "1 1 220px" }}
              placeholder="Add subject (e.g. OS, DSA, M3)"
              aria-label="Add teaching subject"
              value={subjectDraft}
              onChange={(e) => setSubjectDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTeachingSubject();
                }
              }}
            />
            <button type="button" className="btn btn--secondary" onClick={handleAddTeachingSubject}>
              Add Subject
            </button>
          </div>

          {teachingSubjects.length > 0 ? (
            <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
              {teachingSubjects.map((subj) => (
                <span key={subj} className="badge badge--ok inline-flex items-center gap-1.5">
                  <span>{subj}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${subj}`}
                    className="cursor-pointer font-bold opacity-80 hover:opacity-100"
                    onClick={() => setTeachingSubjects(teachingSubjects.filter((s) => s !== subj))}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <div className="muted" style={{ fontSize: "0.82rem" }}>
              No subjects added yet.
            </div>
          )}

          {(detail.availableClasses ?? []).length > 0 && (
            <div className="stack" style={{ gap: "0.4rem" }}>
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <strong style={{ fontSize: "0.9rem" }}>Classes You Teach</strong>
                {teachingClassesCustom && (
                  <button
                    type="button"
                    className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
                    onClick={() => {
                      const allIds = (detail.availableClasses ?? []).map((c) => c.id);
                      setTeachingClassIds(allIds);
                      setTeachingClassesCustom(false);
                    }}
                  >
                    Select All
                  </button>
                )}
              </div>
              <div className="grid-2">
                {(detail.availableClasses ?? []).map((cls) => {
                  const checked = teachingClassesCustom ? teachingClassIds.includes(cls.id) : true;
                  return (
                    <label
                      key={cls.id}
                      className="list-item row cursor-pointer"
                      style={{ alignItems: "center", gap: "0.55rem", padding: "0.55rem 0.75rem" }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => handleToggleTeachingClass(cls.id)}
                      />
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{cls.name}</div>
                        {(cls.branchName || cls.semesterName) && (
                          <div className="muted" style={{ fontSize: "0.75rem" }}>
                            {[cls.branchName, cls.semesterName].filter(Boolean).join(" · ")}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button
              type="button"
              className="btn sc-btn-primary"
              disabled={savingTeaching}
              onClick={() => void handleSaveTeachingPreferences()}
            >
              {savingTeaching ? "Saving..." : "Save Subjects"}
            </button>
          </div>
        </section>
      )}

      <section className="card stack sc-reveal">
        <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h2 className="card__title" style={{ margin: 0 }}>
              Academic &amp; Class Details
            </h2>
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
              Editable for 1 week after registration (until verified by a teacher). Class membership
              is locked for 6 months after the 1-week grace period or teacher verification.
            </p>
          </div>
          {detail.locks.canEditAcademic ? (
            <span className="badge badge--ok">1-Week Grace Period Active</span>
          ) : (
            <span className="badge badge--warn">Locked</span>
          )}
        </div>

        {detail.academic ? (
          <div className="grid-2">
            <div className="list-item">
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                University
              </div>
              <strong>{detail.academic.universityName}</strong>
            </div>
            <div className="list-item">
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                College
              </div>
              <strong>{detail.academic.collegeName}</strong>
            </div>
            <div className="list-item">
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Branch &amp; Roll Number
              </div>
              <strong>
                {detail.academic.branchName} · {detail.academic.rollNumber}
              </strong>
            </div>
            <div className="list-item">
              <div className="muted" style={{ fontSize: "0.78rem" }}>
                Teacher Verification
              </div>
              <strong>{detail.academic.verificationStatus ?? "pending"}</strong>
            </div>
          </div>
        ) : (
          <p className="muted">No academic registration saved yet.</p>
        )}

        {detail.locks.academicLockReason ? (
          <div className="alert">{detail.locks.academicLockReason}</div>
        ) : (
          <div>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditAcademic((v) => !v)}
            >
              {editAcademic ? "Cancel Academic Edit" : "Modify Academic Details"}
            </button>
          </div>
        )}

        {editAcademic && detail.locks.canEditAcademic && catalog && (
          <div className="grid-2" style={{ marginTop: "0.5rem" }}>
            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>University</span>
              <select
                className="input"
                value={universityId}
                onChange={(e) => {
                  setUniversityId(e.target.value);
                  setCollegeId("");
                  setBranchId("");
                  setSemesterId("");
                  setSectionId("");
                }}
              >
                <option value="">Select university</option>
                {catalog.universities.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>College</span>
              <select
                className="input"
                value={collegeId}
                onChange={(e) => {
                  setCollegeId(e.target.value);
                  setBranchId("");
                  setSemesterId("");
                  setSectionId("");
                }}
              >
                <option value="">Select college</option>
                {filteredColleges.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Branch</span>
              <select
                className="input"
                value={branchId}
                onChange={(e) => {
                  setBranchId(e.target.value);
                  setSemesterId("");
                  setSectionId("");
                }}
              >
                <option value="">Select branch</option>
                {filteredBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Semester</span>
              <select
                className="input"
                value={semesterId}
                onChange={(e) => {
                  setSemesterId(e.target.value);
                  setSectionId("");
                }}
              >
                <option value="">Select semester</option>
                {filteredSemesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Section</span>
              <select
                className="input"
                value={sectionId}
                onChange={(e) => setSectionId(e.target.value)}
              >
                <option value="">Select section</option>
                {filteredSections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Roll Number / USN</span>
              <input
                className="input"
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
              />
            </label>

            <div className="row" style={{ gridColumn: "1 / -1", justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={() => void handleSaveAcademic()}
                disabled={saving}
              >
                Save Academic Changes
              </button>
            </div>
          </div>
        )}

        {detail.classMembership && (
          <div
            className="list-item row"
            style={{ justifyContent: "space-between", alignItems: "center" }}
          >
            <div>
              <strong>
                {detail.classMembership.className}
                {detail.classMembership.branchName ? ` — ${detail.classMembership.branchName}` : ""}
              </strong>
              <div className="muted" style={{ fontSize: "0.82rem" }}>
                Joined {new Date(detail.classMembership.joinedAt).toLocaleDateString()}
                {detail.locks.classLeaveLockReason ? ` · ${detail.locks.classLeaveLockReason}` : ""}
              </div>
            </div>
            {detail.locks.canLeaveClass ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => void handleLeaveClass()}
              >
                Leave Class
              </button>
            ) : (
              <span className="badge badge--warn">6-Month Lock</span>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
