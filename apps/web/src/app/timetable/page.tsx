"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AuthenticatedUser, TimetableCellDto } from "@smartcampus/contracts";
import {
  applyTeacherTimetable,
  fetchCurrentUser,
  fetchTimetable,
  getProfileOverride,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const DEPARTMENTS = ["AIML", "DSA", "CSE", "ECE", "EEE", "MECH", "CIVIL"] as const;
const SEMESTERS = Array.from({ length: 12 }, (_, idx) => `Sem ${idx + 1}`);
const YEARS = ["2024", "2025", "2026", "2027", "2028"] as const;

interface PeriodSlot {
  readonly id: string;
  readonly label: string;
  readonly isBreak?: boolean;
}

const PERIOD_SLOTS: readonly PeriodSlot[] = [
  { id: "09:00-10:00", label: "09:00 – 10:00" },
  { id: "10:00-11:00", label: "10:00 – 11:00" },
  { id: "11:00-11:15", label: "11:00 – 11:15 (15 min Break)", isBreak: true },
  { id: "11:15-12:15", label: "11:15 – 12:15" },
  { id: "12:15-13:15", label: "12:15 – 13:15" },
  { id: "14:00-15:00", label: "14:00 – 15:00" },
  { id: "15:00-16:00", label: "15:00 – 16:00" },
];

interface GridCell {
  readonly subject: string;
  readonly teacher: string;
  readonly room?: string;
}

type GridMap = Record<string, GridCell>;

const STORAGE_PREFIX = "sc_preview_timetable_class_";
const TEACHER_STORAGE_PREFIX = "sc_preview_timetable_teacher_";
const MATCHED_CLASSES_PREFIX = "sc_teacher_matched_classes_";

const DEFAULT_AIML_SEM3_GRID: GridMap = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "Prof. Ananya Rao",
    room: "AIML 301",
  },
  "Monday|10:00-11:00": {
    subject: "Data Structures & Algorithms (CS302)",
    teacher: "Dr. Vikram Menon",
    room: "AIML 301",
  },
  "Tuesday|09:00-10:00": {
    subject: "Linear Algebra & Stats (MA301)",
    teacher: "Prof. Meera Iyer",
    room: "Room 204",
  },
  "Wednesday|11:15-12:15": {
    subject: "Python for AI Lab (AI303)",
    teacher: "Prof. Karthik Nair",
    room: "AI Lab 1",
  },
  "Thursday|12:15-13:15": {
    subject: "Database Systems (CS304)",
    teacher: "Prof. Meera Iyer",
    room: "AIML 301",
  },
  "Saturday|09:00-10:00": {
    subject: "AIML Seminar & Mentoring",
    teacher: "Class CR / Mentor",
    room: "Seminar Hall",
  },
};

const DEFAULT_TEACHER_GRID: GridMap = {
  "Monday|09:00-10:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "AIML · Sem 3 (2026)",
    room: "AIML 301",
  },
  "Tuesday|10:00-11:00": {
    subject: "Machine Learning Foundations (AI301)",
    teacher: "CSE · Sem 3 (2026)",
    room: "CSE 202",
  },
  "Wednesday|11:15-12:15": {
    subject: "Deep Learning Lab (AI503)",
    teacher: "AIML · Sem 5 (2025)",
    room: "AI Lab 1",
  },
  "Thursday|09:00-10:00": {
    subject: "Neural Networks Tutorial",
    teacher: "AIML · Sem 3 (2026)",
    room: "Room 304",
  },
  "Friday|14:00-15:00": {
    subject: "Project Mentoring & Research",
    teacher: "Final Year Batch",
    room: "Faculty Cabin 2",
  },
};

function classStorageKey(dept: string, sem: string, year: string): string {
  return `${STORAGE_PREFIX}${dept}__${sem}__${year}`;
}

function teacherStorageKey(userId: string): string {
  return `${TEACHER_STORAGE_PREFIX}${userId}`;
}

function loadClassGrid(dept: string, sem: string, year: string): GridMap {
  if (typeof window === "undefined") return {};
  const key = classStorageKey(dept, sem, year);
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      return JSON.parse(raw) as GridMap;
    }
    if (dept === "AIML" && sem === "Sem 3" && year === "2026") {
      window.localStorage.setItem(key, JSON.stringify(DEFAULT_AIML_SEM3_GRID));
      return DEFAULT_AIML_SEM3_GRID;
    }
  } catch {
    // Ignore storage errors
  }
  return {};
}

function saveClassGrid(dept: string, sem: string, year: string, grid: GridMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(classStorageKey(dept, sem, year), JSON.stringify(grid));
  } catch {
    // Ignore storage errors
  }
}

function loadTeacherGrid(userId: string): GridMap {
  if (typeof window === "undefined") return {};
  const key = teacherStorageKey(userId);
  try {
    const raw = window.localStorage.getItem(key);
    if (raw) {
      return JSON.parse(raw) as GridMap;
    }
    window.localStorage.setItem(key, JSON.stringify(DEFAULT_TEACHER_GRID));
    return DEFAULT_TEACHER_GRID;
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_TEACHER_GRID;
}

function saveTeacherGrid(userId: string, grid: GridMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(teacherStorageKey(userId), JSON.stringify(grid));
  } catch {
    // Ignore storage errors
  }
}

function loadAllClassTimetablesForMatching(): Array<{
  classLabel: string;
  entries: Array<{ day: string; timeSlot: string; subject: string }>;
}> {
  const results: Array<{
    classLabel: string;
    entries: Array<{ day: string; timeSlot: string; subject: string }>;
  }> = [];
  const seenKeys = new Set<string>();

  if (typeof window !== "undefined") {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      seenKeys.add(k);
      try {
        const raw = window.localStorage.getItem(k);
        if (!raw) continue;
        const parsed = JSON.parse(raw) as GridMap;
        const suffix = k.slice(STORAGE_PREFIX.length);
        const [d, s, y] = suffix.split("__");
        const classLabel = `${d ?? "AIML"} · ${s ?? "Sem 3"} (${y ?? "2026"})`;
        const entries = Object.entries(parsed).map(([slotKey, cell]) => {
          const [day = "", timeSlot = ""] = slotKey.split("|");
          return { day, timeSlot, subject: cell.subject };
        });
        results.push({ classLabel, entries });
      } catch {
        // Ignore malformed storage entries
      }
    }
  }

  const defaultKey = `${STORAGE_PREFIX}AIML__Sem 3__2026`;
  if (!seenKeys.has(defaultKey)) {
    results.push({
      classLabel: "AIML · Sem 3 (2026)",
      entries: Object.entries(DEFAULT_AIML_SEM3_GRID).map(([slotKey, cell]) => {
        const [day = "", timeSlot = ""] = slotKey.split("|");
        return { day, timeSlot, subject: cell.subject };
      }),
    });
  }
  return results;
}

const SUBJECT_TINTS = [
  { bg: "rgba(20, 184, 166, 0.14)", border: "rgba(94, 234, 212, 0.32)" },
  { bg: "rgba(56, 189, 248, 0.14)", border: "rgba(125, 211, 252, 0.32)" },
  { bg: "rgba(129, 140, 248, 0.14)", border: "rgba(165, 180, 252, 0.32)" },
  { bg: "rgba(192, 132, 252, 0.14)", border: "rgba(216, 180, 254, 0.32)" },
  { bg: "rgba(251, 191, 36, 0.13)", border: "rgba(253, 224, 71, 0.30)" },
  { bg: "rgba(52, 211, 153, 0.14)", border: "rgba(110, 231, 183, 0.32)" },
  { bg: "rgba(251, 113, 133, 0.13)", border: "rgba(253, 164, 175, 0.30)" },
] as const;

function getSubjectTint(subject: string): { readonly bg: string; readonly border: string } {
  const key = subject.trim().toLowerCase();
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return SUBJECT_TINTS[hash % SUBJECT_TINTS.length]!;
}

function formatUtcHHMM(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/**
 * Build the teacher grid from the backend's combined timetable across all of
 * the teacher's classes. Each cell shows the class on top and the teacher's
 * subject below.
 */
function buildTeacherGridFromTimetable(
  entries: readonly TimetableCellDto[],
  matchedClasses: readonly { readonly sectionId: string; readonly className: string }[],
): GridMap {
  const classNameBySection = new Map<string, string>();
  for (const mc of matchedClasses) classNameBySection.set(mc.sectionId, mc.className);
  const next: GridMap = {};
  for (const cell of entries) {
    const dayName = DAYS[cell.dayOfWeek - 1];
    if (!dayName) continue;
    const slotId = `${formatUtcHHMM(cell.startsAt)}-${formatUtcHHMM(cell.endsAt)}`;
    next[`${dayName}|${slotId}`] = {
      subject: `${cell.subject.name} (${cell.subject.code})`,
      teacher: classNameBySection.get(cell.sectionId) ?? "Class",
    };
  }
  return next;
}

export default function TimetablePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [dept, setDept] = useState<string>("AIML");
  const [sem, setSem] = useState<string>("Sem 3");
  const [customSemMode, setCustomSemMode] = useState(false);
  const [customSemInput, setCustomSemInput] = useState("13");
  const [year, setYear] = useState<string>("2026");
  const [profileSynced, setProfileSynced] = useState(false);
  const [grid, setGrid] = useState<GridMap>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editTeacher, setEditTeacher] = useState("");
  const [editRoom, setEditRoom] = useState("");
  const [applying, setApplying] = useState(false);
  const [matchedClasses, setMatchedClasses] = useState<string[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    async function init() {
      const me = await fetchCurrentUser();
      if (!active) return;
      const u = me.ok ? me.data.user : null;
      setUser(u);

      let activeDept = dept;
      let activeSem = sem;
      let activeYear = year;
      if (u && !profileSynced) {
        const ov = getProfileOverride(u.id);
        if (ov?.department) {
          activeDept = ov.department;
          setDept(ov.department);
        }
        if (ov?.semester) {
          activeSem = ov.semester;
          if (SEMESTERS.includes(ov.semester)) {
            setCustomSemMode(false);
          } else {
            setCustomSemMode(true);
            setCustomSemInput(ov.semester.replace(/\D+/g, "") || "13");
          }
          setSem(ov.semester);
        }
        if (ov?.batchYear) {
          activeYear = ov.batchYear;
          setYear(ov.batchYear);
        }
        setProfileSynced(true);
      }

      if (u?.role === "teacher") {
        const ttRes = await fetchTimetable();
        if (!active) return;
        if (ttRes.ok) {
          const matched = ttRes.data.matchedClasses ?? [];
          setGrid(buildTeacherGridFromTimetable(ttRes.data.entries, matched));
          setMatchedClasses(matched.map((mc) => mc.className));
        } else {
          setGrid(loadTeacherGrid(u.id));
        }
        setLoading(false);
        return;
      }

      const saved = loadClassGrid(activeDept, activeSem, activeYear);
      const ttRes = await fetchTimetable();
      if (!active) return;
      if (ttRes.ok && ttRes.data.entries.length > 0) {
        const merged: GridMap = { ...saved };
        ttRes.data.entries.forEach((cell: TimetableCellDto) => {
          const dayName = DAYS[cell.dayOfWeek - 1];
          if (!dayName) return;
          const slotId = `${formatUtcHHMM(cell.startsAt)}-${formatUtcHHMM(cell.endsAt)}`;
          merged[`${dayName}|${slotId}`] = {
            subject: `${cell.subject.name} (${cell.subject.code})`,
            teacher: "Faculty",
          };
        });
        setGrid(merged);
      } else {
        setGrid(saved);
      }
      setLoading(false);
    }
    void init();
    return () => {
      active = false;
    };
  }, [dept, sem, year, profileSynced]);

  if (loading) {
    return <LoadingScreen message="Loading class timetable..." />;
  }

  const isTeacher = user?.role === "teacher";
  const canEdit = user?.role === "cr" || isTeacher;

  function openEditor(day: string, slot: PeriodSlot) {
    if (!canEdit || slot.isBreak) return;
    const key = `${day}|${slot.id}`;
    const existing = grid[key];
    setEditingKey(key);
    setEditSubject(existing?.subject ?? "");
    setEditTeacher(
      existing?.teacher ?? (isTeacher ? `${dept} · ${sem} (${year})` : (user?.name ?? "")),
    );
    setEditRoom(existing?.room ?? "");
    setNotice(null);
    setMatchError(null);
  }

  function handleSaveCell(e: FormEvent) {
    e.preventDefault();
    if (!editingKey) return;
    const next: GridMap = { ...grid };
    if (!editSubject.trim()) {
      delete next[editingKey];
    } else {
      next[editingKey] = {
        subject: editSubject.trim(),
        teacher: editTeacher.trim() || (isTeacher ? `${dept} · ${sem} (${year})` : "Faculty"),
        room: editRoom.trim() || undefined,
      };
    }
    setGrid(next);
    if (isTeacher && user) {
      saveTeacherGrid(user.id, next);
      setNotice(
        "Saved to your Teacher Timetable. Press Apply & Match Timetable to verify with class timetables.",
      );
    } else {
      saveClassGrid(dept, sem, year, next);
      setNotice(`Saved class timetable for ${dept} · ${sem} · ${year}.`);
    }
    setEditingKey(null);
  }

  function handleRemoveCell(key: string) {
    const next: GridMap = { ...grid };
    delete next[key];
    setGrid(next);
    if (isTeacher && user) {
      saveTeacherGrid(user.id, next);
      setNotice("Removed slot from your Teacher Timetable.");
    } else {
      saveClassGrid(dept, sem, year, next);
      setNotice(`Removed class from ${dept} · ${sem} · ${year}.`);
    }
    setEditingKey(null);
  }

  async function handleTeacherUpload(file: File | null) {
    if (!file || !user) return;
    setUploadedFileName(file.name);
    setMatchError(null);
    setNotice(null);

    if (file.name.endsWith(".txt") || file.name.endsWith(".csv") || file.type.startsWith("text/")) {
      const text = await file.text();
      const next: GridMap = { ...grid };
      let imported = 0;
      for (const rawLine of text.split(/\r?\n/)) {
        const parts = rawLine.split(",").map((p) => p.trim());
        if (parts.length < 4) continue;
        const [dayRaw, slotRaw, classLabel, subject, room] = parts;
        const matchedDay = DAYS.find((d) =>
          d.toLowerCase().startsWith((dayRaw ?? "").toLowerCase().slice(0, 3)),
        );
        const normSlot = (slotRaw ?? "").replace(/\s+/g, "");
        if (!matchedDay || !normSlot || !classLabel || !subject) continue;
        next[`${matchedDay}|${normSlot}`] = {
          subject,
          teacher: classLabel,
          ...(room ? { room } : {}),
        };
        imported += 1;
      }
      setGrid(next);
      saveTeacherGrid(user.id, next);
      setNotice(
        imported > 0
          ? `Imported ${imported} periods from "${file.name}". Press Apply & Match Timetable to verify.`
          : `Attached "${file.name}". Adjust or add your periods below and press Apply & Match Timetable.`,
      );
    } else {
      setNotice(
        `Attached "${file.name}". Review your periods below and press Apply & Match Timetable.`,
      );
    }
  }

  async function handleApplyAndMatch() {
    if (!user) return;
    setApplying(true);
    setNotice(null);
    setMatchError(null);

    const entries = Object.entries(grid).map(([slotKey, cell]) => {
      const [day = "", timeSlot = ""] = slotKey.split("|");
      return {
        day,
        timeSlot,
        classLabel: cell.teacher,
        subject: cell.subject,
        ...(cell.room ? { room: cell.room } : {}),
      };
    });

    if (entries.length === 0) {
      setMatchError("Please add or upload at least one period before clicking Apply.");
      setApplying(false);
      return;
    }

    const classTimetables = loadAllClassTimetablesForMatching();
    const res = await applyTeacherTimetable({ entries, classTimetables });

    let matchedList: string[];
    let matchedCount = 0;

    if (res.ok) {
      matchedList = res.data.matchedClasses;
      matchedCount = res.data.matchedCount;
      if (!res.data.matched) {
        setMatchError(res.data.message);
        setApplying(false);
        return;
      }
    } else {
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
      const found = new Set<string>();
      for (const item of entries) {
        const itemDay = item.day.trim().toLowerCase();
        const itemSlot = item.timeSlot.replace(/\s+/g, "");
        const itemSubj = norm(item.subject);
        const itemCls = norm(item.classLabel);
        const hit = classTimetables.find((ct) => {
          const ctNorm = norm(ct.classLabel);
          if (!ctNorm.includes(itemCls) && !itemCls.includes(ctNorm)) return false;
          return ct.entries.some((ce) => {
            const ceSubj = norm(ce.subject);
            return (
              ce.day.trim().toLowerCase() === itemDay &&
              ce.timeSlot.replace(/\s+/g, "") === itemSlot &&
              (ceSubj.includes(itemSubj) || itemSubj.includes(ceSubj))
            );
          });
        });
        if (hit) {
          found.add(hit.classLabel);
          matchedCount += 1;
        }
      }
      matchedList = [...found];
      if (matchedCount === 0) {
        setMatchError(
          "No slots matched the department class timetables yet. Check Class, Subject, and Time, then press Apply.",
        );
        setApplying(false);
        return;
      }
    }

    // Re-read the combined teacher timetable from the backend so the grid
    // reflects what the server stored (across all of the teacher's classes).
    const refreshed = await fetchTimetable();
    if (refreshed.ok) {
      const serverMatched = refreshed.data.matchedClasses ?? [];
      setGrid(buildTeacherGridFromTimetable(refreshed.data.entries, serverMatched));
      if (serverMatched.length > 0) {
        setMatchedClasses(serverMatched.map((mc) => mc.className));
      } else {
        setMatchedClasses(matchedList);
      }
    } else {
      setMatchedClasses(matchedList);
    }
    if (res.ok && typeof window !== "undefined") {
      try {
        window.localStorage.setItem(
          `${MATCHED_CLASSES_PREFIX}${user.id}`,
          JSON.stringify(matchedList),
        );
      } catch {
        // Ignore storage errors
      }
    }
    setNotice(
      res.ok
        ? res.data.message
        : `Timetable updated (${matchedCount}/${entries.length} periods) across: ${matchedList.join(", ")}.`,
    );
    setApplying(false);
  }

  return (
    <div className="stack">
      <section className="card stack sc-enter">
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
            <h1 className="card__title" style={{ margin: 0 }}>
              {isTeacher
                ? "My Teaching Timetable (Monday – Saturday)"
                : "Class Timetable (Monday – Saturday)"}
            </h1>
            <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
              {user?.role === "cr"
                ? `CR Class Timetable Editor for ${dept} · ${sem} (${year}). All ${dept} ${sem} (${year}) students see this schedule.`
                : user?.role === "student"
                  ? `Showing your ${dept} · ${sem} (${year}) class timetable set by your CR.`
                  : isTeacher
                    ? "Your combined teaching timetable across all your classes (Class on top, Subject below). Add periods manually or upload a file, then press Apply to save and sync with the backend."
                    : "1-hour periods (Monday – Saturday) with a 15-minute break. Scoped per Department, Semester & Year."}
            </p>
          </div>
          {!isTeacher && (
            <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
              <select
                className="input sc-input"
                aria-label="Department"
                value={dept}
                onChange={(e) => {
                  setDept(e.target.value);
                  setEditingKey(null);
                }}
              >
                {DEPARTMENTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                className="input sc-input"
                aria-label="Semester"
                value={customSemMode ? "__custom__" : sem}
                onChange={(e) => {
                  if (e.target.value === "__custom__") {
                    setCustomSemMode(true);
                    const num = Math.max(1, Number.parseInt(customSemInput || "13", 10) || 13);
                    setSem(`Sem ${num}`);
                  } else {
                    setCustomSemMode(false);
                    setSem(e.target.value);
                  }
                  setEditingKey(null);
                }}
              >
                {SEMESTERS.map((s) => (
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
                  className="input sc-input"
                  aria-label="Custom semester number"
                  placeholder="Sem #"
                  style={{ width: "92px" }}
                  value={customSemInput}
                  onChange={(e) => {
                    setCustomSemInput(e.target.value);
                    const num = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(num) && num >= 1 && num <= 99) {
                      setSem(`Sem ${num}`);
                      setEditingKey(null);
                    }
                  }}
                />
              )}
              <select
                className="input sc-input"
                aria-label="Year"
                value={year}
                onChange={(e) => {
                  setYear(e.target.value);
                  setEditingKey(null);
                }}
              >
                {YEARS.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
        {matchError && <div className="sc-alert sc-alert--error">{matchError}</div>}

        {isTeacher && (
          <div
            className="row"
            style={{
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "0.75rem",
              paddingTop: "0.5rem",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div className="row" style={{ alignItems: "center", gap: "0.55rem", flexWrap: "wrap" }}>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.csv,.pdf,.png,.jpg,.jpeg,.docx"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  void handleTeacherUpload(f);
                }}
              />
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                Upload Timetable
              </button>
              <span className="muted" style={{ fontSize: "0.82rem" }}>
                {uploadedFileName
                  ? `Selected: ${uploadedFileName}`
                  : "Upload CSV/TXT/PDF or click any slot below"}
              </span>
            </div>
            <button
              type="button"
              className="btn sc-btn-primary"
              disabled={applying}
              onClick={() => void handleApplyAndMatch()}
            >
              {applying ? "Matching…" : "Apply & Match Timetable"}
            </button>
          </div>
        )}

        {isTeacher && matchedClasses.length > 0 && (
          <div className="row" style={{ alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            <span className="muted" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
              Teaching Classes (Access Granted):
            </span>
            {matchedClasses.map((cls) => (
              <span key={cls} className="badge badge--ok">
                {cls}
              </span>
            ))}
          </div>
        )}
      </section>

      {editingKey && canEdit && (
        <section className="card stack sc-enter">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
            <strong>
              {isTeacher ? "Edit Teaching Slot" : `Edit ${dept} (${sem})`} ·{" "}
              {editingKey.replace("|", " · ")}
            </strong>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditingKey(null)}
            >
              Cancel
            </button>
          </div>
          <form className="stack" onSubmit={handleSaveCell}>
            <div className="grid-2">
              {isTeacher ? (
                <>
                  <input
                    type="text"
                    className="input sc-input"
                    placeholder="Class & Semester (e.g. AIML · Sem 3 (2026))"
                    value={editTeacher}
                    onChange={(e) => setEditTeacher(e.target.value)}
                    required
                  />
                  <input
                    type="text"
                    className="input sc-input"
                    placeholder="Subject name & code (e.g. Machine Learning AI301)"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    required
                  />
                </>
              ) : (
                <>
                  <input
                    type="text"
                    className="input sc-input"
                    placeholder="Subject name & code (e.g. Machine Learning AI301)"
                    value={editSubject}
                    onChange={(e) => setEditSubject(e.target.value)}
                    required
                  />
                  <input
                    type="text"
                    className="input sc-input"
                    placeholder="Teacher name"
                    value={editTeacher}
                    onChange={(e) => setEditTeacher(e.target.value)}
                  />
                </>
              )}
            </div>
            <div
              className="row"
              style={{ justifyContent: "space-between", alignItems: "center", flexWrap: "wrap" }}
            >
              <input
                type="text"
                className="input sc-input"
                style={{ maxWidth: "240px" }}
                placeholder="Room / Lab (optional)"
                value={editRoom}
                onChange={(e) => setEditRoom(e.target.value)}
              />
              <div className="row" style={{ gap: "0.5rem" }}>
                {grid[editingKey] && (
                  <button
                    type="button"
                    className="btn btn--secondary"
                    onClick={() => handleRemoveCell(editingKey)}
                  >
                    Remove Class
                  </button>
                )}
                <button type="submit" className="btn sc-btn-primary">
                  Save Class
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      <section className="card" style={{ overflowX: "auto" }}>
        <table
          style={{
            width: "100%",
            borderCollapse: "collapse",
            minWidth: "780px",
            fontSize: "0.86rem",
          }}
        >
          <thead>
            <tr>
              <th
                style={{
                  textAlign: "left",
                  padding: "0.65rem",
                  borderBottom: "1px solid var(--border)",
                }}
              >
                Time
              </th>
              {DAYS.map((day) => (
                <th
                  key={day}
                  style={{
                    textAlign: "left",
                    padding: "0.65rem",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  {day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERIOD_SLOTS.map((slot) => (
              <tr
                key={slot.id}
                style={slot.isBreak ? { background: "rgba(94, 234, 212, 0.08)" } : undefined}
              >
                <td
                  style={{
                    padding: "0.65rem",
                    borderBottom: "1px solid var(--border)",
                    fontWeight: 600,
                    whiteSpace: "nowrap",
                  }}
                >
                  {slot.label}
                </td>
                {slot.isBreak ? (
                  <td
                    colSpan={DAYS.length}
                    style={{
                      padding: "0.65rem",
                      borderBottom: "1px solid var(--border)",
                      textAlign: "center",
                      color: "#5eead4",
                      fontWeight: 600,
                    }}
                  >
                    Short Break (15 minutes)
                  </td>
                ) : (
                  DAYS.map((day) => {
                    const key = `${day}|${slot.id}`;
                    const cell = grid[key];
                    return (
                      <td
                        key={key}
                        style={{
                          padding: "0.5rem",
                          borderBottom: "1px solid var(--border)",
                          verticalAlign: "top",
                        }}
                      >
                        {cell ? (
                          <div
                            onClick={() => openEditor(day, slot)}
                            style={{
                              padding: "0.45rem 0.55rem",
                              borderRadius: "8px",
                              background: getSubjectTint(cell.subject).bg,
                              border: `1px solid ${getSubjectTint(cell.subject).border}`,
                              cursor: canEdit ? "pointer" : "default",
                            }}
                          >
                            {isTeacher ? (
                              <>
                                <div style={{ fontWeight: 700 }}>{cell.teacher}</div>
                                <div style={{ fontSize: "0.8rem", marginTop: "2px" }}>
                                  {cell.subject}
                                </div>
                                {cell.room ? (
                                  <div className="muted" style={{ fontSize: "0.74rem" }}>
                                    {cell.room}
                                  </div>
                                ) : null}
                              </>
                            ) : (
                              <>
                                <div style={{ fontWeight: 600 }}>{cell.subject}</div>
                                <div className="muted" style={{ fontSize: "0.76rem" }}>
                                  {cell.teacher}
                                  {cell.room ? ` · ${cell.room}` : ""}
                                </div>
                              </>
                            )}
                          </div>
                        ) : canEdit ? (
                          <button
                            type="button"
                            className="btn btn--secondary"
                            style={{
                              width: "100%",
                              padding: "0.35rem",
                              fontSize: "0.76rem",
                              opacity: 0.75,
                            }}
                            onClick={() => openEditor(day, slot)}
                          >
                            {isTeacher ? "+ Free / Add Class" : "+ Add Period"}
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: "0.78rem" }}>
                            —
                          </span>
                        )}
                      </td>
                    );
                  })
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
