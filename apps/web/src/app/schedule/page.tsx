"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AuthenticatedUser, ClassRoomDto, TimetableCellDto } from "@smartcampus/contracts";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../../components/ui/dialog";
import {
  applyTeacherTimetable,
  autoArrangeStudentTimetable,
  autoArrangeTeacherTimetable,
  commitStudentTimetable,
  extractTeacherTimetableUpload,
  fetchClasses,
  fetchCurrentUser,
  fetchTimetable,
  getProfileOverride,
  saveClassTimetableEntries,
  uploadClassTimetableFile,
  type StudentArrangedSlotDto,
  type StudentBatchPromptDto,
} from "../../lib/api";
import { EnsureQueryProvider, queryKeys } from "../../lib/query-client";
import { LoadingScreen } from "../../components/LoadingScreen";
import {
  ScheduleConfirmModal,
  type ScheduleConfirmItem,
} from "../../components/ScheduleConfirmModal";
import { ScheduleHeaderControls } from "../../components/schedule/ScheduleHeaderControls";
import { ScheduleSlotEditorModal } from "../../components/schedule/ScheduleSlotEditorModal";
import { ScheduleWeeklyTable } from "../../components/schedule/ScheduleWeeklyTable";
import {
  mergeAiTimingsToCustomRows,
  normalizeScheduleDay,
  normalizeScheduleTimeSlot,
  type CustomTimingRow,
  type PeriodSlot,
} from "../../lib/schedule-grid";
import {
  buildTeacherGridFromSchedule,
  classEntriesToGrid,
  DAYS,
  formatUtcHHMM,
  gridToClassEntries,
  loadClassGrid,
  loadTeacherGrid,
  MATCHED_CLASSES_PREFIX,
  orderKeysRowByRow,
  saveClassGrid,
  saveTeacherGrid,
  type GridMap,
} from "../../lib/schedule-storage";

interface PendingConfirmation {
  readonly kind: "auto-arrange" | "upload" | "student-arrange";
  readonly title: string;
  readonly summary: string;
  readonly aiPowered: boolean;
  readonly sourceName?: string;
  readonly conflicts: readonly string[];
  readonly nextGrid: GridMap;
  readonly extractedTimings?: readonly CustomTimingRow[];
  readonly matchedClasses: readonly string[];
  readonly items: readonly ScheduleConfirmItem[];
  readonly studentCommitPayload?: {
    readonly planHash: string;
    readonly baseVersion: number;
    readonly includeStudyBlocks: boolean;
    readonly entries: readonly StudentArrangedSlotDto[];
  };
}

function SchedulePageContent() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [setupSubjectsDialogOpen, setSetupSubjectsDialogOpen] = useState(false);
  const [studentBatchPrompts, setStudentBatchPrompts] = useState<readonly StudentBatchPromptDto[]>(
    [],
  );
  const [selectedBatches, setSelectedBatches] = useState<Record<string, string>>({});
  const [studentStudyOptIn, setStudentStudyOptIn] = useState(false);
  const [crClass, setCrClass] = useState<ClassRoomDto | null>(null);
  const [dept, setDept] = useState<string>("AIML");
  const [sem, setSem] = useState<string>("Sem 3");
  const [year, setYear] = useState<string>("2026");
  const [profileSynced, setProfileSynced] = useState(false);
  const [grid, setGrid] = useState<GridMap>({});
  const [animatingKeys, setAnimatingKeys] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const [showScheduleHelp, setShowScheduleHelp] = useState(false);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editDay, setEditDay] = useState("Monday");
  const [editTimeSlot, setEditTimeSlot] = useState("09:00-10:00");
  const [editSubject, setEditSubject] = useState("");
  const [editTeacher, setEditTeacher] = useState("");
  const [editRoom, setEditRoom] = useState("");
  const [customRows, setCustomRows] = useState<CustomTimingRow[]>([]);
  const [aiThinkingLabel, setAiThinkingLabel] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [matchedClasses, setMatchedClasses] = useState<string[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const animTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const id of animTimersRef.current) window.clearTimeout(id);
    };
  }, []);

  const authQuery = useQuery({
    queryKey: queryKeys.authMe,
    queryFn: async (): Promise<AuthenticatedUser | null> => {
      const me = await fetchCurrentUser();
      return me.ok ? me.data.user : null;
    },
    staleTime: 6_000,
    retry: false,
  });
  const user = authQuery.data ?? null;

  const timetableQuery = useQuery({
    queryKey: queryKeys.timetable,
    enabled: authQuery.isFetched,
    queryFn: async () => {
      const res = await fetchTimetable();
      return res.ok ? res.data : null;
    },
  });

  const crClassesQuery = useQuery({
    queryKey: queryKeys.classes,
    enabled: user?.role === "cr",
    queryFn: async () => {
      const res = await fetchClasses();
      return res.ok ? res.data.classes : [];
    },
  });

  useEffect(() => {
    if (!authQuery.isFetched || timetableQuery.isLoading) return;
    if (user?.role === "cr" && crClassesQuery.isLoading) return;

    let activeDept = dept;
    let activeSem = sem;
    let activeYear = year;
    if (user && !profileSynced) {
      const ov = getProfileOverride(user.id);
      if (ov?.department) {
        activeDept = ov.department;
        setDept(ov.department);
      }
      if (ov?.semester) {
        activeSem = ov.semester;
        setSem(ov.semester);
      }
      if (ov?.batchYear) {
        activeYear = ov.batchYear;
        setYear(ov.batchYear);
      }
      setProfileSynced(true);
    }

    const ttData = timetableQuery.data;
    if (user?.role === "teacher") {
      const localSaved = loadTeacherGrid(user.id);
      if (ttData && Array.isArray(ttData.entries) && ttData.entries.length > 0) {
        const matched = ttData.matchedClasses ?? [];
        setGrid(buildTeacherGridFromSchedule(ttData.entries, matched));
        setMatchedClasses(matched.map((mc) => mc.className));
      } else {
        setGrid(localSaved);
        if (ttData && (ttData.matchedClasses?.length ?? 0) > 0) {
          setMatchedClasses((ttData.matchedClasses ?? []).map((mc) => mc.className));
        }
      }
      return;
    }

    if (user?.role === "student" || user?.role === "cr") {
      if (ttData?.studentSchedulePlan && ttData.studentSchedulePlan.length > 0) {
        const studentGrid: GridMap = {};
        const clsNames = new Set<string>();
        for (const slot of ttData.studentSchedulePlan) {
          studentGrid[`${slot.day}|${slot.timeSlot}`] = {
            subject: slot.subject,
            teacher: slot.classLabel,
            ...(slot.room ? { room: slot.room } : {}),
          };
          clsNames.add(slot.classLabel);
        }
        setGrid(studentGrid);
        setMatchedClasses([...clsNames]);
        setStudentStudyOptIn(Boolean(ttData.studentIncludeStudyBlocks));
        return;
      }
    }

    if (user?.role === "cr") {
      const list = crClassesQuery.data ?? [];
      const appointedClass = list.find((c) => c.isCrInClass) ?? list[0] ?? null;
      setCrClass(appointedClass);
      if (appointedClass && appointedClass.timetableEntries.length > 0) {
        setGrid(classEntriesToGrid(appointedClass.timetableEntries));
        return;
      }
    }

    const saved = loadClassGrid(activeDept, activeSem, activeYear);
    if (ttData && ttData.entries.length > 0) {
      const merged: GridMap = { ...saved };
      ttData.entries.forEach((cell: TimetableCellDto) => {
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
  }, [
    authQuery.isFetched,
    user,
    timetableQuery.isLoading,
    timetableQuery.data,
    crClassesQuery.isLoading,
    crClassesQuery.data,
    dept,
    sem,
    year,
    profileSynced,
  ]);

  function animateGridSequential(targetGrid: GridMap, onComplete?: () => void) {
    for (const id of animTimersRef.current) window.clearTimeout(id);
    animTimersRef.current = [];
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

  if (
    authQuery.isLoading ||
    timetableQuery.isLoading ||
    (user?.role === "cr" && crClassesQuery.isLoading)
  ) {
    return <LoadingScreen message="Loading class schedule..." />;
  }

  const isTeacher = user?.role === "teacher";
  const isCr = user?.role === "cr";
  const canEdit = isCr || isTeacher;

  function openEditor(day: string, slot: PeriodSlot, existingKey?: string) {
    if (!canEdit || slot.isBreak) return;
    const key = existingKey ?? `${day}|${slot.id}`;
    const existing = grid[key];
    const [keyDay = day, keyTime = slot.id] = key.split("|");
    setEditingKey(key);
    setEditDay(normalizeScheduleDay(keyDay));
    setEditTimeSlot(normalizeScheduleTimeSlot(keyTime));
    setEditSubject(existing?.subject ?? "");
    setEditTeacher(
      existing?.teacher ?? (isTeacher ? `${dept} · ${sem} (${year})` : (user?.name ?? "")),
    );
    setEditRoom(existing?.room ?? "");
    setNotice(null);
    setMatchError(null);
  }

  async function persistScheduleChange(next: GridMap, message: string) {
    setGrid(next);
    if (isTeacher && user) {
      saveTeacherGrid(user.id, next);
      await applyTeacherTimetable({
        entries: Object.entries(next).map(([slotKey, cell]) => {
          const [day = "", timeSlot = ""] = slotKey.split("|");
          return {
            day,
            timeSlot,
            classLabel: cell.teacher,
            subject: cell.subject,
            ...(cell.room ? { room: cell.room } : {}),
          };
        }),
      }).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: queryKeys.timetable });
      setNotice(message);
    } else {
      await persistCrGrid(next, message);
    }
  }

  async function handleSaveTimingRow(input: {
    oldId: string | null;
    newId: string;
    isBreak: boolean;
  }) {
    if (input.oldId) {
      const filtered = customRows.filter((r) => r.id !== input.oldId && r.id !== input.newId);
      setCustomRows([
        ...filtered,
        {
          id: input.newId,
          ...(input.isBreak ? { isBreak: true } : {}),
          replacedDefaultId: input.oldId,
        },
      ]);
      if (input.oldId !== input.newId) {
        const next: GridMap = {};
        let moved = false;
        for (const [k, v] of Object.entries(grid)) {
          const [d = "", t = ""] = k.split("|");
          const normT = normalizeScheduleTimeSlot(t);
          if (normT === input.oldId) {
            next[`${d}|${input.newId}`] = v;
            moved = true;
          } else if (!next[k]) {
            next[k] = v;
          }
        }
        if (moved) {
          await persistScheduleChange(
            next,
            `Updated schedule timing ${input.oldId} → ${input.newId}.`,
          );
          return;
        }
      }
      setNotice(`Updated timing row to ${input.newId}.`);
    } else {
      const filtered = customRows.filter((r) => r.id !== input.newId);
      setCustomRows([
        ...filtered,
        { id: input.newId, ...(input.isBreak ? { isBreak: true } : {}) },
      ]);
      setNotice(`Added custom time slot ${input.newId}.`);
    }
  }

  async function handleRemoveTimingRow(slotId: string) {
    const filtered = customRows.filter((r) => r.id !== slotId);
    setCustomRows([...filtered, { id: `__hidden__${slotId}`, replacedDefaultId: slotId }]);
    const next: GridMap = {};
    let changed = false;
    for (const [k, v] of Object.entries(grid)) {
      const [, t = ""] = k.split("|");
      if (normalizeScheduleTimeSlot(t) === slotId) {
        changed = true;
      } else {
        next[k] = v;
      }
    }
    if (changed) {
      await persistScheduleChange(next, `Removed ${slotId} time slot from schedule.`);
    } else {
      setNotice(`Removed ${slotId} timing row.`);
    }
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
      setNotice(`Saved schedule for ${crClass.name}.`);
      return;
    }
    setNotice(message);
  }

  async function handleSaveCell(e: FormEvent) {
    e.preventDefault();
    if (!editingKey) return;
    const targetDay = normalizeScheduleDay(editDay) || "Monday";
    const targetTime = normalizeScheduleTimeSlot(editTimeSlot) || "09:00-10:00";
    const targetKey = `${targetDay}|${targetTime}`;
    const next: GridMap = { ...grid };
    if (targetKey !== editingKey) {
      delete next[editingKey];
    }
    if (!editSubject.trim()) {
      delete next[targetKey];
    } else {
      next[targetKey] = {
        subject: editSubject.trim(),
        teacher: editTeacher.trim() || (isTeacher ? `${dept} · ${sem} (${year})` : "Faculty"),
        room: editRoom.trim() || undefined,
      };
    }
    setEditingKey(null);
    await persistScheduleChange(
      next,
      isTeacher
        ? "Saved to your Teaching Schedule."
        : `Saved class schedule for ${dept} · ${sem} · ${year}.`,
    );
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
    setAiThinkingLabel(`Reading "${file.name}"…`);
    try {
      const res =
        isCr && crClass
          ? await uploadClassTimetableFile(crClass.id, file, {
              previewOnly: true,
              onStage: (ev) => setAiThinkingLabel(ev.label),
            })
          : await extractTeacherTimetableUpload(file, {
              onStage: (ev) => setAiThinkingLabel(ev.label),
            });
      setAiThinkingLabel(null);
      if (!res.ok) {
        setMatchError(res.error.message);
        return;
      }
      if (res.data.entries.length === 0) {
        setMatchError(
          `Could not detect schedule periods from "${file.name}". Please upload a clearer photo/CSV or add slots manually.`,
        );
        return;
      }
      const nextGrid: GridMap = res.data.entries.length >= 5 ? {} : { ...grid };
      const items: ScheduleConfirmItem[] = [];
      for (const entry of res.data.entries) {
        const day = normalizeScheduleDay(entry.day);
        const timeSlot = normalizeScheduleTimeSlot(entry.timeSlot);
        nextGrid[`${day}|${timeSlot}`] = {
          subject: entry.subject,
          teacher:
            entry.teacherName?.trim() ||
            (isTeacher ? `${dept} · ${sem} (${year})` : crClass?.name || "Faculty"),
          ...(entry.room ? { room: entry.room } : {}),
        };
        items.push({
          day,
          timeSlot,
          title: entry.subject,
          subtitle: entry.teacherName ?? entry.room ?? null,
        });
      }
      const extractedTimings =
        res.data.timings && res.data.timings.length > 0
          ? mergeAiTimingsToCustomRows(res.data.timings)
          : undefined;
      setPendingConfirm({
        kind: "upload",
        title: "Apply this schedule?",
        summary: `Extracted ${items.length} periods from "${file.name}". Review below and confirm to apply row by row.`,
        aiPowered: Boolean(res.data.aiPowered),
        sourceName: file.name,
        conflicts: [],
        nextGrid,
        ...(extractedTimings ? { extractedTimings } : {}),
        matchedClasses: [],
        items,
      });
    } catch {
      setAiThinkingLabel(null);
      setMatchError("Unable to extract schedule right now. Please try again.");
    }
  }

  async function runStudentAutoArrange(overridePrefs?: {
    includeStudyBlocks?: boolean;
    classPrefs?: ReadonlyArray<{ classId: string; batch: string | null }>;
  }) {
    if (!user) return;
    setMatchError(null);
    setNotice(null);
    setAiThinkingLabel("Comparing your joined class schedules…");
    const currentEntries = Object.entries(grid).map(([slotKey, cell]) => {
      const [day = "", timeSlot = ""] = slotKey.split("|");
      return {
        day,
        timeSlot,
        classLabel: cell.teacher,
        subject: cell.subject,
      };
    });
    const res = await autoArrangeStudentTimetable(
      {
        ...(overridePrefs?.includeStudyBlocks !== undefined
          ? { includeStudyBlocks: overridePrefs.includeStudyBlocks }
          : {}),
        ...(overridePrefs?.classPrefs ? { classPrefs: overridePrefs.classPrefs } : {}),
        currentEntries,
      },
      { onStage: (ev) => setAiThinkingLabel(ev.label) },
    );
    setAiThinkingLabel(null);
    if (!res.ok) {
      setMatchError(res.error.message);
      return;
    }
    if (!overridePrefs?.classPrefs && res.data.needsInput.length > 0) {
      const initialBatches: Record<string, string> = {};
      for (const prompt of res.data.needsInput) {
        initialBatches[prompt.classId] = prompt.options[0] ?? "";
      }
      setSelectedBatches(initialBatches);
      setStudentStudyOptIn(res.data.includeStudyBlocks);
      setStudentBatchPrompts(res.data.needsInput);
      return;
    }
    if (res.data.entries.length === 0) {
      setMatchError(res.data.summary || "No class schedule periods found to arrange yet.");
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
      kind: "student-arrange",
      title: "Apply your schedule?",
      summary: `${res.data.summary} (${res.data.diff.added} new, ${res.data.diff.kept} kept)`,
      aiPowered: true,
      conflicts: res.data.hardConflicts,
      nextGrid,
      matchedClasses: res.data.matchedClasses,
      items,
      studentCommitPayload: {
        planHash: res.data.planHash,
        baseVersion: res.data.baseVersion,
        includeStudyBlocks: res.data.includeStudyBlocks,
        entries: res.data.entries,
      },
    });
  }

  async function handleAutoArrangeClasses() {
    if (!user) return;
    if (user.role !== "teacher") {
      await runStudentAutoArrange();
      return;
    }
    setMatchError(null);
    setNotice(null);
    setAiThinkingLabel("Loading joined class schedules…");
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
    const res = await autoArrangeTeacherTimetable(
      { previewOnly: true, currentEntries },
      { onStage: (ev) => setAiThinkingLabel(ev.label) },
    );
    setAiThinkingLabel(null);
    if (!res.ok) {
      setMatchError(res.error.message);
      return;
    }
    if (res.data.needsConfiguration) {
      setSetupSubjectsDialogOpen(true);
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

    if (snapshot.extractedTimings && snapshot.extractedTimings.length > 0) {
      setCustomRows([...snapshot.extractedTimings]);
    }
    if (snapshot.kind === "student-arrange" && snapshot.studentCommitPayload) {
      const commitRes = await commitStudentTimetable(snapshot.studentCommitPayload);
      if (!commitRes.ok) {
        setConfirmBusy(false);
        setMatchError(commitRes.error.message);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.timetable });
      setMatchedClasses([...snapshot.matchedClasses]);
    } else if (isTeacher) {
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
      await queryClient.invalidateQueries({ queryKey: queryKeys.timetable });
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
        ...(snapshot.extractedTimings ? { timings: snapshot.extractedTimings } : {}),
        entries: gridToClassEntries(snapshot.nextGrid),
      });
      if (!saveRes.ok) {
        setConfirmBusy(false);
        setMatchError(saveRes.error.message);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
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
    <div className="stack sc-schedule-shell" style={{ gap: "10px", paddingBottom: "84px" }}>
      <ScheduleHeaderControls
        isTeacher={isTeacher}
        canEdit={canEdit}
        userRole={user?.role}
        aiThinkingLabel={aiThinkingLabel}
        notice={notice}
        matchError={matchError}
        uploadedFileName={uploadedFileName}
        showScheduleHelp={showScheduleHelp}
        matchedClasses={matchedClasses}
        onUploadFile={(f) => void handleScheduleUpload(f)}
        onAutoArrange={() => void handleAutoArrangeClasses()}
        onToggleHelp={() => setShowScheduleHelp((v) => !v)}
      />

      {editingKey && canEdit && (
        <ScheduleSlotEditorModal
          editingKey={editingKey}
          isTeacher={isTeacher}
          crClass={crClass}
          dept={dept}
          sem={sem}
          hasExistingCell={Boolean(grid[editingKey])}
          editDay={editDay}
          editTimeSlot={editTimeSlot}
          editSubject={editSubject}
          editTeacher={editTeacher}
          editRoom={editRoom}
          onChangeDay={setEditDay}
          onChangeTimeSlot={setEditTimeSlot}
          onChangeSubject={setEditSubject}
          onChangeTeacher={setEditTeacher}
          onChangeRoom={setEditRoom}
          onSave={(e) => void handleSaveCell(e)}
          onRemove={() => void handleRemoveCell(editingKey)}
          onCancel={() => setEditingKey(null)}
        />
      )}

      <ScheduleWeeklyTable
        grid={grid}
        customRows={customRows}
        animatingKeys={animatingKeys}
        canEdit={canEdit}
        isTeacher={isTeacher}
        onSelectSlot={openEditor}
        onSaveTimingRow={handleSaveTimingRow}
        onRemoveTimingRow={handleRemoveTimingRow}
      />

      {pendingConfirm && (
        <ScheduleConfirmModal
          title={pendingConfirm.title}
          summary={pendingConfirm.summary}
          aiPowered={pendingConfirm.aiPowered}
          aiBadgeLabel={pendingConfirm.kind === "upload" ? "AI Extracted" : "AI Arranged"}
          conflicts={pendingConfirm.conflicts}
          items={pendingConfirm.items}
          busy={confirmBusy}
          onCancel={() => setPendingConfirm(null)}
          onConfirm={() => void handleConfirmApplyPending()}
        />
      )}

      {setupSubjectsDialogOpen && (
        <Dialog
          open
          onOpenChange={(open) => (!open ? setSetupSubjectsDialogOpen(false) : undefined)}
        >
          <DialogContent aria-label="Configure teaching subjects">
            <DialogTitle className="card__title m-0">Set Up Teaching Subjects?</DialogTitle>
            <DialogDescription className="text-[0.88rem] opacity-90">
              Select the subjects and classes you teach in your Profile before running Auto Arrange.
            </DialogDescription>
            <div className="row mt-2 flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setSetupSubjectsDialogOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={() => {
                  setSetupSubjectsDialogOpen(false);
                  router.push("/profile#teaching");
                }}
              >
                Configure Now
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {studentBatchPrompts.length > 0 && (
        <Dialog open onOpenChange={(open) => (!open ? setStudentBatchPrompts([]) : undefined)}>
          <DialogContent aria-label="Choose Lab Batch">
            <DialogTitle className="card__title m-0">Choose Your Lab Batch</DialogTitle>
            <DialogDescription className="text-[0.86rem] opacity-90">
              Pick your batch split so Auto Arrange schedules only your labs and tutorials.
            </DialogDescription>
            <div className="stack gap-2.5">
              {studentBatchPrompts.map((p) => (
                <label key={p.classId} className="sc-field">
                  <span className="sc-field__label">{p.className}</span>
                  <select
                    className="select sc-input"
                    aria-label={`Batch for ${p.className}`}
                    value={selectedBatches[p.classId] ?? p.options[0] ?? ""}
                    onChange={(e) =>
                      setSelectedBatches((prev) => ({ ...prev, [p.classId]: e.target.value }))
                    }
                  >
                    {p.options.map((opt) => (
                      <option key={opt} value={opt}>
                        Batch {opt}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label className="row cursor-pointer items-center gap-2 text-[0.84rem]">
                <input
                  type="checkbox"
                  checked={studentStudyOptIn}
                  onChange={(e) => setStudentStudyOptIn(e.target.checked)}
                />
                <span>Fill free gaps with smart deadline study blocks</span>
              </label>
            </div>
            <div className="row mt-2 flex-wrap justify-end gap-2">
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setStudentBatchPrompts([])}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={() => {
                  const classPrefs = studentBatchPrompts.map((p) => ({
                    classId: p.classId,
                    batch: selectedBatches[p.classId] || null,
                  }));
                  const includeStudy = studentStudyOptIn;
                  setStudentBatchPrompts([]);
                  void runStudentAutoArrange({ includeStudyBlocks: includeStudy, classPrefs });
                }}
              >
                Continue Auto Arrange
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export default function SchedulePage() {
  return (
    <EnsureQueryProvider>
      <SchedulePageContent />
    </EnsureQueryProvider>
  );
}
