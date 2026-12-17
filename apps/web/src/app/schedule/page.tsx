"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AuthenticatedUser, ClassRoomDto, TimetableCellDto } from "@smartcampus/contracts";
import {
  applyTeacherTimetable,
  autoArrangeTeacherTimetable,
  extractTeacherTimetableUpload,
  fetchClasses,
  fetchCurrentUser,
  fetchTimetable,
  getProfileOverride,
  saveClassTimetableEntries,
  uploadClassTimetableFile,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import {
  ScheduleConfirmModal,
  type ScheduleConfirmItem,
} from "../../components/ScheduleConfirmModal";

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

interface PendingConfirmation {
  readonly kind: "auto-arrange" | "upload";
  readonly title: string;
  readonly summary: string;
  readonly aiPowered: boolean;
  readonly sourceName?: string;
  readonly conflicts: readonly string[];
  readonly nextGrid: GridMap;
  readonly matchedClasses: readonly string[];
  readonly items: readonly ScheduleConfirmItem[];
}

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

function gridToClassEntries(grid: GridMap) {
  return Object.entries(grid).map(([slotKey, cell]) => {
    const [day = "Monday", timeSlot = "09:00-10:00"] = slotKey.split("|");
    return {
      day,
      timeSlot,
      subject: cell.subject,
      room: cell.room ?? null,
      teacherName: cell.teacher || null,
    };
  });
}

function classEntriesToGrid(entries: ClassRoomDto["timetableEntries"]): GridMap {
  const next: GridMap = {};
  for (const slot of entries) {
    next[`${slot.day}|${slot.timeSlot}`] = {
      subject: slot.subject,
      teacher: slot.teacherName ?? "Faculty",
      ...(slot.room ? { room: slot.room } : {}),
    };
  }
  return next;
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

function buildTeacherGridFromSchedule(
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

/** Order slot keys strictly row by row (PERIOD_SLOTS top-to-bottom), then column by column (DAYS). */
function orderKeysRowByRow(targetGrid: GridMap): string[] {
  const ordered: string[] = [];
  const seen = new Set<string>();
  for (const slot of PERIOD_SLOTS) {
    if (slot.isBreak) continue;
    for (const day of DAYS) {
      const key = `${day}|${slot.id}`;
      if (targetGrid[key]) {
        ordered.push(key);
        seen.add(key);
      }
    }
  }
  for (const key of Object.keys(targetGrid)) {
    if (!seen.has(key)) ordered.push(key);
  }
  return ordered;
}

export default function SchedulePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [crClass, setCrClass] = useState<ClassRoomDto | null>(null);
  const [dept, setDept] = useState<string>("AIML");
  const [sem, setSem] = useState<string>("Sem 3");
  const [customSemMode, setCustomSemMode] = useState(false);
  const [customSemInput, setCustomSemInput] = useState("13");
  const [year, setYear] = useState<string>("2026");
  const [profileSynced, setProfileSynced] = useState(false);
  const [grid, setGrid] = useState<GridMap>({});
  const [animatingKeys, setAnimatingKeys] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  const [showScheduleHelp, setShowScheduleHelp] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editTeacher, setEditTeacher] = useState("");
  const [editRoom, setEditRoom] = useState("");
  const [aiThinkingLabel, setAiThinkingLabel] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [matchedClasses, setMatchedClasses] = useState<string[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const animTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of animTimersRef.current) window.clearTimeout(id);
    };
  }, []);

  function clearAnimationTimers() {
    for (const id of animTimersRef.current) window.clearTimeout(id);
    animTimersRef.current = [];
  }

  function animateGridSequential(targetGrid: GridMap, onComplete?: () => void) {
    clearAnimationTimers();
    const keys = orderKeysRowByRow(targetGrid);
    if (keys.length === 0) {
      setGrid(targetGrid);
      setAnimatingKeys({});
      onComplete?.();
      return;
    }

    setGrid({});
    setAnimatingKeys({});

    keys.forEach((key, index) => {
      const t = window.setTimeout(() => {
        const cell = targetGrid[key];
        if (cell) {
          setGrid((prev) => ({ ...prev, [key]: cell }));
          setAnimatingKeys((prev) => ({ ...prev, [key]: true }));
        }
        if (index === keys.length - 1) {
          const doneTimer = window.setTimeout(() => {
            setAnimatingKeys({});
            onComplete?.();
          }, 360);
          animTimersRef.current.push(doneTimer);
        }
      }, index * 70);
      animTimersRef.current.push(t);
    });
  }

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
        const localSaved = loadTeacherGrid(u.id);
        if (ttRes.ok && Array.isArray(ttRes.data.entries) && ttRes.data.entries.length > 0) {
          const matched = ttRes.data.matchedClasses ?? [];
          setGrid(buildTeacherGridFromSchedule(ttRes.data.entries, matched));
          setMatchedClasses(matched.map((mc) => mc.className));
        } else {
          setGrid(localSaved);
          if (ttRes.ok && (ttRes.data.matchedClasses?.length ?? 0) > 0) {
            setMatchedClasses((ttRes.data.matchedClasses ?? []).map((mc) => mc.className));
          }
        }
        setLoading(false);
        return;
      }

      if (u?.role === "cr") {
        const clsRes = await fetchClasses();
        if (!active) return;
        const appointedClass = clsRes.ok
          ? (clsRes.data.classes.find((c) => c.isCrInClass) ?? clsRes.data.classes[0] ?? null)
          : null;
        setCrClass(appointedClass);
        if (appointedClass && appointedClass.timetableEntries.length > 0) {
          setGrid(classEntriesToGrid(appointedClass.timetableEntries));
          setLoading(false);
          return;
        }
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
    return <LoadingScreen message="Loading class schedule..." />;
  }

  const isTeacher = user?.role === "teacher";
  const isCr = user?.role === "cr";
  const canEdit = isCr || isTeacher;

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

  async function persistCrGrid(next: GridMap, message: string) {
    saveClassGrid(dept, sem, year, next);
    if (crClass) {
      const res = await saveClassTimetableEntries(crClass.id, {
        entries: gridToClassEntries(next),
      });
      if (!res.ok) {
        setMatchError(res.error.message);
        return;
      }
      setNotice(`Saved schedule for ${crClass.name}.`);
      return;
    }
    setNotice(message);
  }

  async function handleSaveCell(e: FormEvent) {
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
    setEditingKey(null);
    if (isTeacher && user) {
      saveTeacherGrid(user.id, next);
      setNotice(
        "Saved to your Teaching Schedule. Click Auto arrange classes to sync across all classes.",
      );
    } else {
      await persistCrGrid(next, `Saved class schedule for ${dept} · ${sem} · ${year}.`);
    }
  }

  async function handleRemoveCell(key: string) {
    const next: GridMap = { ...grid };
    delete next[key];
    setGrid(next);
    setEditingKey(null);
    if (isTeacher && user) {
      saveTeacherGrid(user.id, next);
      setNotice("Removed slot from your Teaching Schedule.");
    } else {
      await persistCrGrid(next, `Removed period from ${dept} · ${sem} · ${year}.`);
    }
  }

  async function handleScheduleUpload(file: File | null) {
    if (!file || !user) return;
    setUploadedFileName(file.name);
    setMatchError(null);
    setNotice(null);
    setAiThinkingLabel(`AI is thinking… reading "${file.name}"`);

    try {
      let extractedEntries: Array<{
        readonly day: string;
        readonly timeSlot: string;
        readonly subject: string;
        readonly room?: string | null;
        readonly teacherName?: string | null;
      }> = [];
      let aiPowered = false;

      if (isCr && crClass) {
        const res = await uploadClassTimetableFile(crClass.id, file, { previewOnly: true });
        if (!res.ok) {
          setMatchError(res.error.message);
          setAiThinkingLabel(null);
          return;
        }
        extractedEntries = res.data.entries;
        aiPowered = Boolean(res.data.aiPowered);
      } else {
        const res = await extractTeacherTimetableUpload(file);
        if (!res.ok) {
          setMatchError(res.error.message);
          setAiThinkingLabel(null);
          return;
        }
        extractedEntries = res.data.entries;
        aiPowered = res.data.aiPowered;
      }

      setAiThinkingLabel(null);

      if (extractedEntries.length === 0) {
        setMatchError(
          `Could not detect schedule periods from "${file.name}". Please upload a clearer photo/CSV or add slots manually.`,
        );
        return;
      }

      const nextGrid: GridMap = { ...grid };
      const items: ScheduleConfirmItem[] = [];
      for (const entry of extractedEntries) {
        const key = `${entry.day}|${entry.timeSlot}`;
        nextGrid[key] = {
          subject: entry.subject,
          teacher:
            entry.teacherName?.trim() ||
            (isTeacher ? `${dept} · ${sem} (${year})` : crClass?.name || "Faculty"),
          ...(entry.room ? { room: entry.room } : {}),
        };
        items.push({
          day: entry.day,
          timeSlot: entry.timeSlot,
          title: entry.subject,
          subtitle: entry.teacherName ?? entry.room ?? null,
        });
      }

      setPendingConfirm({
        kind: "upload",
        title: "Apply this schedule?",
        summary: `Extracted ${items.length} periods from "${file.name}". Review below and confirm to apply row by row.`,
        aiPowered,
        sourceName: file.name,
        conflicts: [],
        nextGrid,
        matchedClasses: [],
        items,
      });
    } catch {
      setAiThinkingLabel(null);
      setMatchError("Unable to extract schedule right now. Please try again.");
    }
  }

  async function handleAutoArrangeClasses() {
    if (!user) return;
    setMatchError(null);
    setNotice(null);
    setAiThinkingLabel("AI is thinking… comparing all classes' schedules");

    const currentEntries = Object.entries(grid).map(([slotKey, cell]) => {
      const [day = "", timeSlot = ""] = slotKey.split("|");
      return {
        day,
        timeSlot,
        classLabel: cell.teacher,
        subject: cell.subject,
        ...(cell.room ? { room: cell.room } : {}),
      };
    });

    const res = await autoArrangeTeacherTimetable({
      previewOnly: true,
      currentEntries,
    });
    setAiThinkingLabel(null);

    if (!res.ok) {
      setMatchError(res.error.message);
      return;
    }

    if (res.data.entries.length === 0) {
      setMatchError(res.data.summary || "No matching class schedules found to arrange yet.");
      return;
    }

    const nextGrid: GridMap = {};
    const items: ScheduleConfirmItem[] = [];
    for (const slot of res.data.entries) {
      nextGrid[`${slot.day}|${slot.timeSlot}`] = {
        subject: slot.subject,
        teacher: slot.classLabel,
        ...(slot.room ? { room: slot.room } : {}),
      };
      items.push({
        day: slot.day,
        timeSlot: slot.timeSlot,
        title: slot.subject,
        subtitle: `${slot.classLabel}${slot.room ? ` · ${slot.room}` : ""}`,
      });
    }

    setPendingConfirm({
      kind: "auto-arrange",
      title: "Apply this schedule?",
      summary: res.data.summary,
      aiPowered: res.data.aiPowered,
      conflicts: res.data.conflictedSkipped,
      nextGrid,
      matchedClasses: res.data.matchedClasses,
      items,
    });
  }

  async function handleConfirmApplyPending() {
    if (!pendingConfirm || !user) return;
    setConfirmBusy(true);
    setMatchError(null);

    const snapshot = pendingConfirm;

    if (isTeacher) {
      saveTeacherGrid(user.id, snapshot.nextGrid);
      const entries = Object.entries(snapshot.nextGrid).map(([slotKey, cell]) => {
        const [day = "", timeSlot = ""] = slotKey.split("|");
        return {
          day,
          timeSlot,
          classLabel: cell.teacher,
          subject: cell.subject,
          ...(cell.room ? { room: cell.room } : {}),
        };
      });
      await applyTeacherTimetable({ entries }).catch(() => undefined);
      if (snapshot.matchedClasses.length > 0) {
        setMatchedClasses([...snapshot.matchedClasses]);
        try {
          window.localStorage.setItem(
            `${MATCHED_CLASSES_PREFIX}${user.id}`,
            JSON.stringify(snapshot.matchedClasses),
          );
        } catch {
          // Ignore storage errors
        }
      }
    } else if (isCr && crClass) {
      const saveRes = await saveClassTimetableEntries(crClass.id, {
        sourceName: snapshot.sourceName ?? crClass.timetableSourceName ?? "Uploaded Schedule",
        entries: gridToClassEntries(snapshot.nextGrid),
      });
      if (!saveRes.ok) {
        setConfirmBusy(false);
        setMatchError(saveRes.error.message);
        return;
      }
      saveClassGrid(dept, sem, year, snapshot.nextGrid);
    } else {
      saveClassGrid(dept, sem, year, snapshot.nextGrid);
    }

    setConfirmBusy(false);
    setPendingConfirm(null);
    animateGridSequential(snapshot.nextGrid, () => {
      setNotice(
        snapshot.kind === "auto-arrange"
          ? snapshot.summary
          : `Applied ${snapshot.items.length} periods cleanly.`,
      );
    });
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
                ? "My Teaching Schedule (Monday – Saturday)"
                : "Class Schedule (Monday – Saturday)"}
            </h1>
            {!isTeacher && (
              <p className="muted" style={{ margin: "0.2rem 0 0", fontSize: "0.86rem" }}>
                {isCr
                  ? crClass
                    ? `CR Schedule Editor for ${crClass.name}. Upload a schedule photo or click any slot to edit manually.`
                    : `CR Class Schedule Editor for ${dept} · ${sem} (${year}). Upload a photo or edit slots manually.`
                  : user?.role === "student"
                    ? `Showing your ${dept} · ${sem} (${year}) class schedule.`
                    : "1-hour periods (Monday – Saturday) with a 15-minute break. Scoped per Department, Semester & Year."}
              </p>
            )}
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

        {aiThinkingLabel && (
          <div
            className="list-item row"
            role="status"
            aria-live="polite"
            style={{
              alignItems: "center",
              gap: "0.65rem",
              borderColor: "rgba(45, 212, 191, 0.45)",
              background: "rgba(20, 184, 166, 0.12)",
            }}
          >
            <span className="sc-btn-spinner" aria-hidden="true" />
            <strong>{aiThinkingLabel}</strong>
          </div>
        )}
        {notice && <div className="sc-alert sc-alert--success">{notice}</div>}
        {matchError && <div className="sc-alert sc-alert--error">{matchError}</div>}

        {canEdit && (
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
                accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
                style={{ display: "none" }}
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  e.target.value = "";
                  void handleScheduleUpload(f);
                }}
              />
              <button
                type="button"
                className="btn btn--secondary"
                disabled={Boolean(aiThinkingLabel)}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload Schedule Photo / File
              </button>
              <span className="muted" style={{ fontSize: "0.82rem" }}>
                {uploadedFileName
                  ? `Last uploaded: ${uploadedFileName}`
                  : "Upload photo/PDF/CSV or click any slot below to enter manually"}
              </span>
            </div>
            {isTeacher && (
              <div className="row" style={{ alignItems: "center", gap: "0.45rem" }}>
                <button
                  type="button"
                  className="btn sc-btn-primary"
                  disabled={Boolean(aiThinkingLabel)}
                  onClick={() => void handleAutoArrangeClasses()}
                >
                  {aiThinkingLabel ? "AI is thinking…" : "Auto arrange classes"}
                </button>
                <button
                  type="button"
                  aria-label="Schedule instructions"
                  aria-expanded={showScheduleHelp}
                  title="How teaching schedule works"
                  onClick={() => setShowScheduleHelp((v) => !v)}
                  className="btn btn--secondary"
                  style={{
                    width: "34px",
                    height: "34px",
                    minHeight: "34px",
                    padding: 0,
                    borderRadius: "999px",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 700,
                    fontSize: "0.9rem",
                  }}
                >
                  ?
                </button>
              </div>
            )}
          </div>
        )}

        {isTeacher && showScheduleHelp && (
          <div
            className="list-item sc-enter"
            role="note"
            style={{
              fontSize: "0.84rem",
              borderColor: "rgba(56, 189, 248, 0.35)",
              background: "rgba(56, 189, 248, 0.08)",
            }}
          >
            Your combined teaching schedule across all your classes (Class on top, Subject below).
            Add periods manually or upload a file, then press Auto arrange classes to compare and
            sync with the backend.
          </div>
        )}

        {isTeacher && matchedClasses.length > 0 && (
          <div className="row" style={{ alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
            <span className="muted" style={{ fontSize: "0.82rem", fontWeight: 600 }}>
              Arranged Classes:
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
              {isTeacher ? "Edit Teaching Slot" : `Edit ${crClass?.name ?? `${dept} (${sem})`}`} ·{" "}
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
          <form className="stack" onSubmit={(e) => void handleSaveCell(e)}>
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
                    onClick={() => void handleRemoveCell(editingKey)}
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
                    const isAnimating = Boolean(animatingKeys[key]);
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
                            className={isAnimating ? "sc-cell-apply-enter" : undefined}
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

      {pendingConfirm && (
        <ScheduleConfirmModal
          title={pendingConfirm.title}
          summary={pendingConfirm.summary}
          aiPowered={pendingConfirm.aiPowered}
          items={pendingConfirm.items}
          conflicts={pendingConfirm.conflicts}
          busy={confirmBusy}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => void handleConfirmApplyPending()}
        />
      )}
    </div>
  );
}
