"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import type {
  AcademicCatalogPayload,
  TeacherTeachingClassOption,
  UserProfileDetailPayload,
} from "@smartcampus/contracts";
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
import { formatSemLabel, parseSemesterNumber } from "../../lib/semester";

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
  const [academicCustomSemNum, setAcademicCustomSemNum] = useState("13");
  const [sectionId, setSectionId] = useState("");
  const [academicCustomSection, setAcademicCustomSection] = useState("");
  const [rollNumber, setRollNumber] = useState("");

  // Teacher teaching preferences (Subjects You Teach & taught classes)
  const [teachingSubjects, setTeachingSubjects] = useState<string[]>([]);
  const [subjectsByClass, setSubjectsByClass] = useState<Record<string, string[]>>({});
  const [subjectDraft, setSubjectDraft] = useState("");
  const [teachingClassIds, setTeachingClassIds] = useState<string[]>([]);
  const [teachingClassesCustom, setTeachingClassesCustom] = useState(false);
  const [savingTeaching, setSavingTeaching] = useState(false);
  const [showTeachingHelp, setShowTeachingHelp] = useState(false);
  const [activeClassPicker, setActiveClassPicker] = useState<TeacherTeachingClassOption | null>(
    null,
  );
  const [classPickerDraft, setClassPickerDraft] = useState<string[]>([]);
  const [showJoinClassPrompt, setShowJoinClassPrompt] = useState(false);

  // Student / CR schedule preferences (lab batch & smart study blocks)
  const [studentIncludeStudyBlocks, setStudentIncludeStudyBlocks] = useState(false);
  const [studentBatchMap, setStudentBatchMap] = useState<Record<string, string | null>>({});
  const [savingStudentPref, setSavingStudentPref] = useState(false);

  const containerRef = useContainerReveal(loading);
  const parallaxRef = useParallax<HTMLDivElement>();

  async function loadProfile() {
    setLoading(true);
    setError(null);
    const meRes = await fetchCurrentUser();
    if (!meRes.ok) {
      setDetail(null);
      setLoading(false);
      return;
    }
    const [profRes, catRes] = await Promise.all([fetchUserProfile(), fetchOnboardingCatalog()]);
    if (!profRes.ok) {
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
      const allClasses = d.availableClasses ?? [];
      const allIds = allClasses.map((c) => c.id);
      setTeachingSubjects(prefs ? [...prefs.subjects] : []);
      const loadedMap: Record<string, string[]> = {};
      if (prefs?.subjectsByClass) {
        for (const [cid, list] of Object.entries(prefs.subjectsByClass)) {
          loadedMap[cid] = [...list];
        }
      }
      setSubjectsByClass(loadedMap);
      setTeachingClassesCustom(Boolean(prefs?.classesCustomized));
      setTeachingClassIds(prefs?.classesCustomized ? [...prefs.classIds] : allIds);
      if (allClasses.length === 0) {
        setShowJoinClassPrompt(true);
      }
      if (prefs?.autoMatchedClasses && prefs.autoMatchedClasses.length > 0) {
        setNotice(
          `Auto-matched your subjects to new schedules in: ${prefs.autoMatchedClasses.join(", ")}.`,
        );
      }
    } else if (d.studentPreferences) {
      setStudentIncludeStudyBlocks(Boolean(d.studentPreferences.includeStudyBlocks));
      const nextMap: Record<string, string | null> = {};
      for (const cp of d.studentPreferences.classPrefs) {
        nextMap[cp.classId] = cp.batch;
      }
      setStudentBatchMap(nextMap);
    }
    if (catRes.ok) {
      setCatalog(catRes.data);
    }
    setLoading(false);
  }

  useEffect(() => {
    void loadProfile();
  }, []);

  useEffect(() => {
    if (!activeClassPicker && !showJoinClassPrompt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (activeClassPicker) setActiveClassPicker(null);
      else if (showJoinClassPrompt) setShowJoinClassPrompt(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeClassPicker, showJoinClassPrompt]);

  const dedupedUniversities = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.universities ?? []).filter((u) => {
      const k = u.name.trim().toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [catalog]);

  const filteredColleges = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.colleges ?? [])
      .filter((c) => !universityId || c.universityId === universityId)
      .filter((c) => {
        const k = `${c.universityId}:${c.name.trim().toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [catalog, universityId]);

  const filteredBranches = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.branches ?? [])
      .filter((b) => !collegeId || b.collegeId === collegeId)
      .filter((b) => {
        const k = `${b.collegeId}:${b.name.trim().toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [catalog, collegeId]);

  const filteredSemesters = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.semesters ?? [])
      .filter((s) => !branchId || s.branchId === branchId)
      .filter((s) => {
        const k = `${s.branchId}:${s.name.trim().toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [catalog, branchId]);

  const filteredSections = useMemo(() => {
    const seen = new Set<string>();
    return (catalog?.sections ?? [])
      .filter(
        (sec) =>
          (!branchId || sec.branchId === branchId) &&
          (!semesterId || sec.semesterId === semesterId),
      )
      .filter((sec) => {
        const k = `${sec.branchId}:${sec.semesterId}:${sec.name.trim().toLowerCase()}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
  }, [catalog, branchId, semesterId]);

  const availableClassesList = detail?.availableClasses ?? [];
  const allClassScheduleSubjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const cls of availableClassesList) {
      for (const s of cls.scheduleSubjects ?? []) {
        const key = s.trim().toLowerCase();
        if (key && !map.has(key)) map.set(key, s.trim());
      }
    }
    return [...map.values()];
  }, [availableClassesList]);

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
      bio: detail?.user.role === "teacher" ? bio.trim() || null : null,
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
    let resolvedSemesterId: string | undefined = semesterId || undefined;
    let resolvedSemesterNumber: number | undefined;
    if (semesterId.startsWith("__num__:")) {
      resolvedSemesterNumber = Number(semesterId.slice("__num__:".length));
      resolvedSemesterId = undefined;
    } else if (semesterId === "__custom__") {
      const parsed = Number.parseInt(academicCustomSemNum.trim(), 10);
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
      if (!academicCustomSection.trim()) {
        setError("Enter a custom section name (e.g. C, D, AIML-A).");
        return;
      }
      resolvedSectionName = academicCustomSection.trim();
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
        ...(resolvedSemesterId ? { semesterId: resolvedSemesterId } : {}),
        ...(resolvedSemesterNumber ? { semesterNumber: resolvedSemesterNumber } : {}),
        ...(resolvedSectionId ? { sectionId: resolvedSectionId } : {}),
        ...(resolvedSectionName ? { sectionName: resolvedSectionName } : {}),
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

  const classesWithoutSchedule = availableClassesList.filter((c) => !c.hasSchedule);
  const strictJoinedScheduleMode =
    availableClassesList.length > 0 &&
    classesWithoutSchedule.length === 0 &&
    allClassScheduleSubjects.length > 0;
  const typedSubjectSuggestions = subjectDraft.trim()
    ? allClassScheduleSubjects.filter(
        (s) =>
          s.toLowerCase().includes(subjectDraft.trim().toLowerCase()) &&
          !teachingSubjects.some((t) => t.toLowerCase() === s.toLowerCase()),
      )
    : [];

  function addSubjectValue(rawValue: string) {
    const clean = rawValue.trim();
    if (!clean) return;
    if (strictJoinedScheduleMode) {
      const exact = allClassScheduleSubjects.find((s) => s.toLowerCase() === clean.toLowerCase());
      if (!exact) {
        setError("Choose a subject from your joined class schedules.");
        return;
      }
      if (!teachingSubjects.some((t) => t.toLowerCase() === exact.toLowerCase())) {
        setTeachingSubjects([...teachingSubjects, exact]);
      }
      setSubjectDraft("");
      setError(null);
      return;
    }
    if (teachingSubjects.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setSubjectDraft("");
      return;
    }
    setTeachingSubjects([...teachingSubjects, clean]);
    setSubjectDraft("");
    setError(null);
  }

  function handleAddTeachingSubject() {
    if (strictJoinedScheduleMode && typedSubjectSuggestions.length > 0) {
      const exact = typedSubjectSuggestions.find(
        (s) => s.toLowerCase() === subjectDraft.trim().toLowerCase(),
      );
      addSubjectValue(exact ?? typedSubjectSuggestions[0]!);
      return;
    }
    addSubjectValue(subjectDraft);
  }

  function openClassSubjectPicker(cls: TeacherTeachingClassOption) {
    const existing = subjectsByClass[cls.id] ?? [];
    // If only 1 subject is selected overall and class has none explicitly stored, pre-check it automatically
    const singleFallback =
      existing.length === 0 && teachingSubjects.length === 1
        ? (cls.scheduleSubjects ?? []).filter(
            (s) => s.toLowerCase() === teachingSubjects[0]!.toLowerCase(),
          )
        : existing;
    setClassPickerDraft(singleFallback.length > 0 ? [...singleFallback] : [...existing]);
    setActiveClassPicker(cls);
  }

  async function confirmClassSubjectPicker() {
    if (!activeClassPicker || !detail) return;
    const nextByClass: Record<string, string[]> = {
      ...subjectsByClass,
      [activeClassPicker.id]: classPickerDraft,
    };
    const nextCheckedIds = new Set(teachingClassIds);
    if (classPickerDraft.length > 0) {
      nextCheckedIds.add(activeClassPicker.id);
    }
    const unionMap = new Map<string, string>();
    for (const list of Object.values(nextByClass)) {
      for (const s of list) unionMap.set(s.toLowerCase(), s);
    }
    for (const s of teachingSubjects) {
      if (!unionMap.has(s.toLowerCase())) unionMap.set(s.toLowerCase(), s);
    }
    const nextSubjects = [...unionMap.values()];
    setSubjectsByClass(nextByClass);
    setTeachingSubjects(nextSubjects);
    const allIds = availableClassesList.map((c) => c.id);
    const nextClassIds = allIds.filter((id) => nextCheckedIds.has(id));
    const isCustom = nextClassIds.length !== allIds.length;
    setTeachingClassIds(nextClassIds);
    setTeachingClassesCustom(isCustom);
    setActiveClassPicker(null);

    setSavingTeaching(true);
    const res = await updateUserProfile({
      teachingPreferences: {
        subjects: nextSubjects,
        subjectsByClass: nextByClass,
        classIds: nextClassIds,
        classesCustomized: isCustom,
      },
    });
    setSavingTeaching(false);
    if (res.ok) {
      setDetail(res.data);
      setNotice(`Saved subjects for ${activeClassPicker.name}.`);
    } else {
      setError(res.error.message);
    }
  }

  function handleToggleTeachingClass(classId: string) {
    const allIds = availableClassesList.map((c) => c.id);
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
    let subjectsToSave = [...teachingSubjects];
    if (pendingSubject) {
      if (strictJoinedScheduleMode) {
        const matched = allClassScheduleSubjects.find(
          (s) => s.toLowerCase() === pendingSubject.toLowerCase(),
        );
        if (!matched) {
          setSavingTeaching(false);
          setError("Choose a subject from your joined class schedules.");
          return;
        }
        if (!subjectsToSave.some((s) => s.toLowerCase() === matched.toLowerCase())) {
          subjectsToSave = [...subjectsToSave, matched];
        }
      } else if (!subjectsToSave.some((s) => s.toLowerCase() === pendingSubject.toLowerCase())) {
        subjectsToSave = [...subjectsToSave, pendingSubject];
      }
      setTeachingSubjects(subjectsToSave);
      setSubjectDraft("");
    }

    // If teacher selected only 1 subject, auto-apply it to active classes without extra clicks
    const nextByClass: Record<string, string[]> = { ...subjectsByClass };
    if (subjectsToSave.length === 1) {
      const single = subjectsToSave[0]!;
      for (const cls of availableClassesList) {
        if (!cls.hasSchedule) {
          nextByClass[cls.id] = [single];
        } else {
          const matchedInCls = (cls.scheduleSubjects ?? []).find(
            (s) => s.toLowerCase() === single.toLowerCase(),
          );
          if (matchedInCls && (!nextByClass[cls.id] || nextByClass[cls.id]!.length === 0)) {
            nextByClass[cls.id] = [matchedInCls];
          }
        }
      }
      setSubjectsByClass(nextByClass);
    }

    const res = await updateUserProfile({
      teachingPreferences: {
        subjects: subjectsToSave,
        subjectsByClass: nextByClass,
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

  async function handleSaveStudentPreferences() {
    if (!detail?.studentPreferences) return;
    setSavingStudentPref(true);
    setError(null);
    setNotice(null);
    const res = await updateUserProfile({
      studentPreferences: {
        includeStudyBlocks: studentIncludeStudyBlocks,
        classPrefs: detail.studentPreferences.classPrefs.map((cp) => ({
          classId: cp.classId,
          batch: studentBatchMap[cp.classId] ?? null,
          electiveIds: cp.electiveIds,
        })),
      },
    });
    setSavingStudentPref(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setDetail(res.data);
    setNotice("Batch and study schedule preferences saved.");
  }

  return (
    <div className="stack sc-classes-shell" ref={containerRef} style={{ paddingBottom: "84px" }}>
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
                {detail.user.role === "teacher"
                  ? "Customize your avatar/logo, bio, GitHub & LinkedIn links, and privacy settings."
                  : "Customize your avatar/logo, GitHub & LinkedIn links, and privacy settings."}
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
            {photoUrl &&
            /^(\/(?!\/)|https?:\/\/|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(
              photoUrl.trim(),
            ) ? (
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

            {detail.user.id.startsWith("preview-") && (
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
                  <span>Sem</span>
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
                      aria-label="Custom sem number"
                      placeholder="Enter sem # (e.g. 13)"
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

            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>LinkedIn Account Link (optional)</span>
              <input
                className="input"
                type="url"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="https://linkedin.com/in/username"
              />
            </label>
          </div>

          {detail.user.role === "teacher" && (
            <label className="stack" style={{ gap: "0.3rem" }}>
              <span>Bio (optional — visible publicly)</span>
              <textarea
                className="input"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Write a short bio about yourself..."
                maxLength={500}
              />
            </label>
          )}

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
                  ? detail.user.role === "teacher"
                    ? "Public: Anyone can view your name, email, bio, GitHub, and LinkedIn links."
                    : "Public: Anyone can view your name, email, GitHub, and LinkedIn links."
                  : "Private: Your email, GitHub, and LinkedIn links are hidden from classmates; visible only to Teacher & Admin."}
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
              <div className="row" style={{ alignItems: "center", gap: "0.45rem" }}>
                <h2 className="card__title" style={{ margin: 0 }}>
                  Subjects You Teach
                </h2>
                <button
                  type="button"
                  aria-label="How Subjects You Teach works"
                  aria-expanded={showTeachingHelp}
                  title="How Subjects You Teach works"
                  onClick={() => setShowTeachingHelp((v) => !v)}
                  className="btn btn--secondary inline-flex h-[26px] min-h-[26px] w-[26px] items-center justify-center rounded-full p-0 text-xs font-bold"
                >
                  ?
                </button>
              </div>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.84rem" }}>
                Select subjects from your joined classes for Auto Arrange and Assignments.
              </p>
            </div>
            <span className="badge badge--ok">
              {teachingSubjects.length} {teachingSubjects.length === 1 ? "subject" : "subjects"}
            </span>
          </div>

          {showTeachingHelp && (
            <div className="list-item border-sky-400/35 bg-sky-400/10 text-[0.83rem]" role="note">
              Start typing to pick subjects from your joined class schedules, or click any joined
              class below to select and confirm the subjects you teach there. Selecting a single
              subject applies it across your classes automatically.
            </div>
          )}

          {availableClassesList.length === 0 ? (
            <div className="list-item stack" style={{ gap: "0.5rem" }}>
              <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                Join or create a class to select subjects
              </div>
              <div className="muted" style={{ fontSize: "0.82rem" }}>
                Subjects come from your joined classes&apos; schedules. You can still set temporary
                subjects below and they will auto-match once you join a class.
              </div>
              <div className="row" style={{ gap: "0.5rem" }}>
                <Link href="/classes" className="btn sc-btn-primary">
                  Open Classes
                </Link>
              </div>
            </div>
          ) : classesWithoutSchedule.length > 0 ? (
            <div className="alert text-[0.82rem]">
              Schedule not set yet for{" "}
              <strong>{classesWithoutSchedule.map((c) => c.name).join(", ")}</strong> — contact
              class admin/CR. Subjects entered here will auto-match once the schedule is set.
            </div>
          ) : null}

          <div className="stack" style={{ gap: "0.35rem", position: "relative" }}>
            <div className="row" style={{ gap: "0.5rem", flexWrap: "wrap" }}>
              <input
                type="text"
                className="input sc-input"
                style={{ flex: "1 1 220px" }}
                placeholder={
                  strictJoinedScheduleMode
                    ? "Type to pick a class subject..."
                    : "Add subject (e.g. OS, DSA)"
                }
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
              <button
                type="button"
                className="btn btn--secondary"
                onClick={handleAddTeachingSubject}
              >
                Add Subject
              </button>
            </div>
            {subjectDraft.trim() && (
              <div className="list-item stack" style={{ gap: "0.3rem", padding: "0.45rem" }}>
                {typedSubjectSuggestions.length > 0 ? (
                  <div className="row" style={{ gap: "0.35rem", flexWrap: "wrap" }}>
                    {typedSubjectSuggestions.slice(0, 12).map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
                        onClick={() => addSubjectValue(suggestion)}
                      >
                        + {suggestion}
                      </button>
                    ))}
                  </div>
                ) : strictJoinedScheduleMode ? (
                  <span className="muted text-xs">
                    No matching subject found in your joined class schedules.
                  </span>
                ) : null}
              </div>
            )}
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
                    onClick={() => {
                      const nextList = teachingSubjects.filter((s) => s !== subj);
                      setTeachingSubjects(nextList);
                      const cleanedMap: Record<string, string[]> = {};
                      for (const [cid, list] of Object.entries(subjectsByClass)) {
                        cleanedMap[cid] = list.filter(
                          (item) => item.toLowerCase() !== subj.toLowerCase(),
                        );
                      }
                      setSubjectsByClass(cleanedMap);
                    }}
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

          {availableClassesList.length > 0 && (
            <div className="stack" style={{ gap: "0.4rem" }}>
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <strong style={{ fontSize: "0.9rem" }}>
                  Classes You Teach{" "}
                  <span className="muted font-normal text-xs">
                    (click a class to pick subjects)
                  </span>
                </strong>
                {teachingClassesCustom && (
                  <button
                    type="button"
                    className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
                    onClick={() => {
                      const allIds = availableClassesList.map((c) => c.id);
                      setTeachingClassIds(allIds);
                      setTeachingClassesCustom(false);
                    }}
                  >
                    Select All
                  </button>
                )}
              </div>
              <div className="grid-2">
                {availableClassesList.map((cls) => {
                  const checked = teachingClassesCustom ? teachingClassIds.includes(cls.id) : true;
                  const chosenForClass = subjectsByClass[cls.id] ?? [];
                  return (
                    <div
                      key={cls.id}
                      className="list-item stack"
                      style={{ gap: "0.4rem", padding: "0.6rem 0.75rem" }}
                    >
                      <div
                        className="row"
                        style={{
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "0.5rem",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => openClassSubjectPicker(cls)}
                          className="text-left cursor-pointer"
                          style={{ background: "none", border: "none", padding: 0, flex: 1 }}
                        >
                          <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>{cls.name}</div>
                          <div className="muted" style={{ fontSize: "0.75rem" }}>
                            {[cls.branchName, cls.semesterName].filter(Boolean).join(" · ") ||
                              (cls.hasSchedule
                                ? `${cls.scheduleSubjects?.length ?? 0} class subjects`
                                : "Schedule not set — contact admin/CR")}
                          </div>
                        </button>
                        <input
                          type="checkbox"
                          aria-label={`Include ${cls.name}`}
                          checked={checked}
                          onChange={() => handleToggleTeachingClass(cls.id)}
                        />
                      </div>
                      {chosenForClass.length > 0 && (
                        <div className="row" style={{ gap: "0.3rem", flexWrap: "wrap" }}>
                          {chosenForClass.map((s) => (
                            <span key={s} className="badge badge--ok text-[0.7rem]">
                              {s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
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

      {showJoinClassPrompt &&
        detail.user.role === "teacher" &&
        availableClassesList.length === 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Join a class"
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(5, 8, 22, 0.8)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 10000,
              padding: "16px",
            }}
          >
            <div className="card stack sc-enter" style={{ width: "100%", maxWidth: "400px" }}>
              <h3 className="card__title" style={{ margin: 0 }}>
                Join a Class First
              </h3>
              <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                Join or create a class in Classes so your class subjects appear automatically here.
              </p>
              <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setShowJoinClassPrompt(false)}
                >
                  Later
                </button>
                <Link href="/classes" className="btn sc-btn-primary">
                  Go to Classes
                </Link>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {activeClassPicker &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Select subjects for ${activeClassPicker.name}`}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(5, 8, 22, 0.82)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 10000,
              padding: "16px",
            }}
          >
          <div className="card stack sc-enter" style={{ width: "100%", maxWidth: "440px" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="card__title" style={{ margin: 0 }}>
                {activeClassPicker.name} — Subjects
              </h3>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setActiveClassPicker(null)}
              >
                Close
              </button>
            </div>
            {(activeClassPicker.scheduleSubjects ?? []).length > 0 ? (
              <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
                {(activeClassPicker.scheduleSubjects ?? []).map((subj) => {
                  const selected = classPickerDraft.some(
                    (s) => s.toLowerCase() === subj.toLowerCase(),
                  );
                  return (
                    <button
                      key={subj}
                      type="button"
                      className={`btn ${selected ? "sc-btn-primary" : "btn--secondary"} !min-h-8 !px-2.5 !py-1 text-xs`}
                      onClick={() =>
                        setClassPickerDraft((prev) =>
                          selected
                            ? prev.filter((s) => s.toLowerCase() !== subj.toLowerCase())
                            : [...prev, subj],
                        )
                      }
                    >
                      {selected ? `✓ ${subj}` : subj}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="alert text-[0.84rem]">
                Schedule not set yet for <strong>{activeClassPicker.name}</strong> — contact the
                group admin/CR to upload the timetable first.
              </div>
            )}
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setActiveClassPicker(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={savingTeaching}
                onClick={() => void confirmClassSubjectPicker()}
              >
                {savingTeaching ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>,
          document.body,
        )}

      {(detail.user.role === "student" || detail.user.role === "cr") &&
        detail.studentPreferences && (
          <section id="teaching" className="card stack sc-reveal">
            <div
              className="row"
              style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
            >
              <div>
                <h2 className="card__title" style={{ margin: 0 }}>
                  Schedule &amp; Batch Preferences
                </h2>
                <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.84rem" }}>
                  Choose your lab batch per class and whether Auto Arrange weaves free gaps into
                  study blocks for upcoming deadlines.
                </p>
              </div>
              <span className="badge badge--ok">
                {detail.studentPreferences.classPrefs.length}{" "}
                {detail.studentPreferences.classPrefs.length === 1 ? "class" : "classes"}
              </span>
            </div>

            <label
              className="list-item row cursor-pointer"
              style={{ alignItems: "center", gap: "0.65rem", padding: "0.65rem 0.8rem" }}
            >
              <input
                type="checkbox"
                checked={studentIncludeStudyBlocks}
                onChange={(e) => setStudentIncludeStudyBlocks(e.target.checked)}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.88rem" }}>
                  Add smart study blocks to free gaps
                </div>
                <div className="muted" style={{ fontSize: "0.78rem" }}>
                  Uses upcoming assignment due dates and exams (EDF urgency) inside 45-min free
                  slots.
                </div>
              </div>
            </label>

            {detail.studentPreferences.classPrefs.length > 0 && (
              <div className="grid-2">
                {detail.studentPreferences.classPrefs.map((cp) => (
                  <div key={cp.classId} className="list-item stack" style={{ gap: "0.4rem" }}>
                    <strong>{cp.className}</strong>
                    <label className="sc-field">
                      <span className="sc-field__label">Lab / Tutorial Batch</span>
                      {cp.availableBatches.length > 0 ? (
                        <select
                          className="select sc-input"
                          value={studentBatchMap[cp.classId] ?? ""}
                          onChange={(e) =>
                            setStudentBatchMap((prev) => ({
                              ...prev,
                              [cp.classId]: e.target.value || null,
                            }))
                          }
                        >
                          <option value="">Auto / All batches</option>
                          {cp.availableBatches.map((b) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          className="input sc-input"
                          placeholder="e.g. B1 or leave blank"
                          value={studentBatchMap[cp.classId] ?? ""}
                          onChange={(e) =>
                            setStudentBatchMap((prev) => ({
                              ...prev,
                              [cp.classId]: e.target.value.trim() || null,
                            }))
                          }
                        />
                      )}
                    </label>
                  </div>
                ))}
              </div>
            )}

            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={savingStudentPref}
                onClick={() => void handleSaveStudentPreferences()}
              >
                {savingStudentPref ? "Saving..." : "Save Preferences"}
              </button>
            </div>
          </section>
        )}

      {detail.user.role !== "teacher" && (
        <section className="card stack sc-reveal">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <div>
              <h2 className="card__title" style={{ margin: 0 }}>
                Academic &amp; Class Details
              </h2>
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
                Editable for 1 week after registration (until verified by a teacher). Class
                membership is locked for 6 months after the 1-week grace period or teacher
                verification.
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
                  {dedupedUniversities.map((u) => (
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
                <span>Sem</span>
                <select
                  className="input"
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
                  <option value="">Select sem</option>
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((num) => {
                    const match = filteredSemesters.find((s) => parseSemesterNumber(s) === num);
                    return (
                      <option
                        key={`profile-sem-${num}`}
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
                  <option value="__custom__">Custom sem…</option>
                </select>
                {semesterId === "__custom__" && (
                  <input
                    type="number"
                    min={1}
                    max={99}
                    step={1}
                    className="input"
                    aria-label="Academic custom sem number"
                    placeholder="Enter sem # (e.g. 13)"
                    value={academicCustomSemNum}
                    onChange={(e) => setAcademicCustomSemNum(e.target.value)}
                  />
                )}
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
                  {semesterId && filteredSections.length === 0 && (
                    <>
                      <option value="__sec__:A">A</option>
                      <option value="__sec__:B">B</option>
                      <option value="__sec__:C">C</option>
                    </>
                  )}
                  <option value="__custom_section__">Custom section…</option>
                </select>
                {sectionId === "__custom_section__" && (
                  <input
                    type="text"
                    maxLength={20}
                    className="input"
                    aria-label="Academic custom section name"
                    placeholder="Enter section (e.g. C, D, AIML-A)"
                    value={academicCustomSection}
                    onChange={(e) => setAcademicCustomSection(e.target.value)}
                  />
                )}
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
                  {detail.classMembership.branchName
                    ? ` — ${detail.classMembership.branchName}`
                    : ""}
                </strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  Joined {new Date(detail.classMembership.joinedAt).toLocaleDateString()}
                  {detail.locks.classLeaveLockReason
                    ? ` · ${detail.locks.classLeaveLockReason}`
                    : ""}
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
      )}
    </div>
  );
}
