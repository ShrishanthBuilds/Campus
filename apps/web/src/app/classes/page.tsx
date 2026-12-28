"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  ClassMessageDto,
  ClassRoomDto,
  EventDto,
  LibraryResourceDto,
} from "@smartcampus/contracts";
import { extractScheduleSubjectsFromEntries } from "./classes-subject-helpers";
import {
  fetchClasses,
  fetchClassMessages,
  fetchCurrentUser,
  fetchEvents,
  fetchLibraryResources,
  fetchOnboardingCatalog,
  fetchUserProfile,
  saveClassTimetableEntries,
  sendClassMessage,
  updateClassRoom,
  updateUserProfile,
  uploadClassTimetableFile,
} from "../../lib/api";
import { mergeAiTimingsToCustomRows, type CustomTimingRow } from "../../lib/schedule-grid";
import { apiBaseUrl, type ProgressStageEvent } from "../../lib/api/client";
import { EnsureQueryProvider, queryKeys } from "../../lib/query-client";
import {
  ClassScheduleGrid,
  type ClassScheduleEntryPayload,
} from "../../components/ClassScheduleGrid";
import { LoadingScreen } from "../../components/LoadingScreen";
import { SignInButton } from "../../components/SignInButton";
import {
  ScheduleConfirmModal,
  type ScheduleConfirmItem,
} from "../../components/ScheduleConfirmModal";
import { AssignmentsWorkspace } from "../../components/AssignmentsWorkspace";
import { ClassAvatar } from "../../components/classes/ClassAvatar";
import { ClassesListView } from "../../components/classes/ClassesListView";
import { ClassChatPanel, type ChatAttachmentDraft } from "../../components/classes/ClassChatPanel";
import { ClassNotesPanel } from "../../components/classes/ClassNotesPanel";
import { ClassEventsPanel } from "../../components/classes/ClassEventsPanel";
import { ClassInviteQrModal } from "../../components/classes/ClassInviteQrModal";
import { ClassSettingsModal } from "../../components/classes/ClassSettingsModal";

type ClassWorkspaceTab = "chat" | "notes" | "schedule" | "events" | "assignments";

function parseWorkspaceTab(raw: string | null): ClassWorkspaceTab {
  if (raw === "notes" || raw === "events" || raw === "assignments" || raw === "schedule") {
    return raw;
  }
  return raw === "timetable" ? "schedule" : "chat";
}

function ClassesWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const queryClassId = searchParams.get("classId");
  const queryTab = parseWorkspaceTab(searchParams.get("tab"));

  const [selectedClassId, setSelectedClassId] = useState<string | null>(queryClassId);
  const [activeTab, setActiveTab] = useState<ClassWorkspaceTab>(
    queryTab === "schedule" || queryTab === "notes" || queryTab === "assignments"
      ? "chat"
      : queryTab,
  );
  const [schedulePopupOpen, setSchedulePopupOpen] = useState(queryTab === "schedule");
  const [notesPopupOpen, setNotesPopupOpen] = useState(queryTab === "notes");
  const [assignmentsPopupOpen, setAssignmentsPopupOpen] = useState(queryTab === "assignments");
  const [sseConnected, setSseConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [renameModalOpen, setRenameModalOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [subjectsModalOpen, setSubjectsModalOpen] = useState(false);
  const [classSubjectsDraft, setClassSubjectsDraft] = useState<string[]>([]);
  const [classSubjectsBusy, setClassSubjectsBusy] = useState(false);

  const [uploadingTimetable, setUploadingTimetable] = useState(false);
  const [uploadStage, setUploadStage] = useState<ProgressStageEvent | null>(null);
  const [pendingTimetableConfirm, setPendingTimetableConfirm] = useState<{
    sourceName: string | null;
    aiPowered: boolean;
    timings?: CustomTimingRow[];
    entries: Array<{
      day: string;
      timeSlot: string;
      subject: string;
      room?: string | null;
      teacherName?: string | null;
    }>;
    items: ScheduleConfirmItem[];
  } | null>(null);

  useEffect(() => {
    if (queryClassId) setSelectedClassId(queryClassId);
    const rawTab = searchParams.get("tab");
    if (rawTab) {
      const parsed = parseWorkspaceTab(rawTab);
      if (parsed === "schedule") {
        setSchedulePopupOpen(true);
      } else if (parsed === "notes") {
        setNotesPopupOpen(true);
      } else if (parsed === "assignments") {
        setAssignmentsPopupOpen(true);
      } else {
        setActiveTab(parsed);
      }
    }
  }, [queryClassId, searchParams]);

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

  const classesQuery = useQuery({
    queryKey: queryKeys.classes,
    enabled: Boolean(user),
    queryFn: async (): Promise<ClassRoomDto[]> => {
      const res = await fetchClasses();
      if (!res.ok) throw new Error(res.error.message);
      return res.data.classes;
    },
  });

  const catalogQuery = useQuery({
    queryKey: queryKeys.catalog,
    enabled: Boolean(user),
    queryFn: async (): Promise<AcademicCatalogPayload | null> => {
      const res = await fetchOnboardingCatalog();
      return res.ok ? res.data : null;
    },
    staleTime: 60_000,
  });

  const classes = classesQuery.data ?? [];
  const catalog = catalogQuery.data ?? null;
  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId],
  );

  useEffect(() => {
    setSseConnected(false);
    if (!selectedClass || typeof EventSource === "undefined") return;
    let es: EventSource | null = null;
    const classId = selectedClass.id;
    const streamUrl = `${apiBaseUrl()}/classes/${encodeURIComponent(classId)}/stream`;

    const onConnected = () => setSseConnected(true);
    const onError = () => setSseConnected(false);
    const onClassMessage = (evt: MessageEvent) => {
      setSseConnected(true);
      try {
        const parsed = JSON.parse(String(evt.data)) as { message?: ClassMessageDto };
        const incoming = parsed.message;
        if (!incoming) return;
        queryClient.setQueryData(
          queryKeys.classMessages(classId),
          (old: { messages: ClassMessageDto[]; canSendMessages: boolean } | undefined) => {
            if (!old) return { messages: [incoming], canSendMessages: true };
            if (old.messages.some((m) => m.id === incoming.id)) return old;
            return { ...old, messages: [...old.messages, incoming] };
          },
        );
      } catch {
        // Ignore malformed SSE event payload
      }
    };
    const onFileStatus = () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.classNotes(classId) });
    };

    const closeStream = () => {
      if (!es) return;
      es.removeEventListener("connected", onConnected);
      es.removeEventListener("class.message", onClassMessage);
      es.removeEventListener("file.status", onFileStatus);
      es.onerror = null;
      es.close();
      es = null;
      setSseConnected(false);
    };

    const openStream = () => {
      if (es || (typeof document !== "undefined" && document.hidden)) return;
      es = new EventSource(streamUrl, { withCredentials: true });
      es.addEventListener("connected", onConnected);
      es.addEventListener("class.message", onClassMessage);
      es.addEventListener("file.status", onFileStatus);
      es.onerror = onError;
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        closeStream();
      } else {
        openStream();
        void queryClient.invalidateQueries({ queryKey: queryKeys.classMessages(classId) });
      }
    };

    openStream();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      closeStream();
    };
  }, [selectedClass, queryClient]);

  useEffect(() => {
    const anyModalOpen =
      subjectsModalOpen ||
      renameModalOpen ||
      schedulePopupOpen ||
      assignmentsPopupOpen ||
      notesPopupOpen;
    if (!anyModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (subjectsModalOpen) setSubjectsModalOpen(false);
      else if (renameModalOpen) setRenameModalOpen(false);
      else if (schedulePopupOpen) setSchedulePopupOpen(false);
      else if (assignmentsPopupOpen) setAssignmentsPopupOpen(false);
      else if (notesPopupOpen) setNotesPopupOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    subjectsModalOpen,
    renameModalOpen,
    schedulePopupOpen,
    assignmentsPopupOpen,
    notesPopupOpen,
  ]);

  const messagesQuery = useQuery({
    queryKey: queryKeys.classMessages(selectedClass?.id ?? ""),
    enabled: Boolean(selectedClass),
    refetchInterval: sseConnected ? false : 4000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const res = await fetchClassMessages(selectedClass!.id);
      if (!res.ok) return { messages: [] as ClassMessageDto[], canSendMessages: true };
      return res.data;
    },
  });

  const notesQuery = useQuery({
    queryKey: queryKeys.classNotes(selectedClass?.id ?? ""),
    enabled: Boolean(selectedClass && activeTab === "notes"),
    queryFn: async (): Promise<LibraryResourceDto[]> => {
      const res = await fetchLibraryResources({
        ...(selectedClass?.branchId ? { branchId: selectedClass.branchId } : {}),
      });
      if (!res.ok) return [];
      return res.data.resources.filter((r) => !r.classId || r.classId === selectedClass!.id);
    },
  });

  const eventsQuery = useQuery({
    queryKey: queryKeys.classEvents(selectedClass?.id ?? ""),
    enabled: Boolean(selectedClass && activeTab === "events"),
    queryFn: async (): Promise<EventDto[]> => {
      const res = await fetchEvents({
        ...(selectedClass?.branchId ? { branchId: selectedClass.branchId } : {}),
        limit: 50,
      });
      if (!res.ok) return [];
      return res.data.events.filter(
        (e) =>
          e.classId === selectedClass!.id || (!e.classId && e.branchId === selectedClass!.branchId),
      );
    },
  });

  const sendMsgMutation = useMutation({
    mutationFn: async (input: { body: string; attachment: ChatAttachmentDraft | null }) => {
      const res = await sendClassMessage(selectedClass!.id, {
        body: input.body,
        ...(input.attachment
          ? {
              attachmentUrl: input.attachment.url,
              attachmentName: input.attachment.name,
              attachmentType: input.attachment.type,
            }
          : {}),
      });
      if (!res.ok) throw new Error(res.error.message);
      return res.data.message;
    },
    onSuccess: (msg) => {
      queryClient.setQueryData(
        queryKeys.classMessages(selectedClass!.id),
        (old: { messages: ClassMessageDto[]; canSendMessages: boolean } | undefined) =>
          old
            ? old.messages.some((m) => m.id === msg.id)
              ? old
              : { ...old, messages: [...old.messages, msg] }
            : { messages: [msg], canSendMessages: true },
      );
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Failed to send message."),
  });

  const saveTimetableMutation = useMutation({
    mutationFn: async (payload: {
      sourceName?: string | null;
      timings?: readonly CustomTimingRow[];
      entries: ClassScheduleEntryPayload[];
    }) => {
      const res = await saveClassTimetableEntries(selectedClass!.id, payload);
      if (!res.ok) throw new Error(res.error.message);
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
    },
  });

  const teacherProfileQuery = useQuery({
    queryKey: ["sc-teacher-profile", user?.id ?? "anon"],
    enabled: Boolean(user && user.role === "teacher"),
    queryFn: async () => {
      const res = await fetchUserProfile();
      return res.ok ? res.data : null;
    },
    staleTime: 10_000,
  });

  async function handleTimetableUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedClass) return;
    setError(null);
    setNotice(null);
    setUploadStage({ stage: "reading", label: "Reading data…" });
    setUploadingTimetable(true);
    const res = await uploadClassTimetableFile(selectedClass.id, file, {
      previewOnly: true,
      onStage: (ev) => setUploadStage(ev),
    });
    setUploadingTimetable(false);
    setUploadStage(null);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    if (res.data.entries.length === 0) {
      setError(
        `Could not detect schedule periods from "${file.name}". Try a clearer photo or add periods manually.`,
      );
      return;
    }
    const extractedTimings =
      res.data.timings && res.data.timings.length > 0
        ? mergeAiTimingsToCustomRows(res.data.timings)
        : undefined;
    setPendingTimetableConfirm({
      sourceName: res.data.sourceName ?? file.name,
      aiPowered: Boolean(res.data.aiPowered),
      ...(extractedTimings ? { timings: extractedTimings } : {}),
      entries: res.data.entries.map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        subject: item.subject,
        room: item.room ?? null,
        teacherName: item.teacherName ?? null,
      })),
      items: res.data.entries.map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        title: item.subject,
        subtitle: item.teacherName ?? item.room ?? null,
      })),
    });
  }

  async function handleConfirmTimetableUpload() {
    if (!selectedClass || !pendingTimetableConfirm) return;
    setError(null);
    try {
      await saveTimetableMutation.mutateAsync({
        sourceName: pendingTimetableConfirm.sourceName,
        ...(pendingTimetableConfirm.timings ? { timings: pendingTimetableConfirm.timings } : {}),
        entries: pendingTimetableConfirm.entries,
      });
      setPendingTimetableConfirm(null);
      setNotice(`Applied schedule and timings for ${selectedClass.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save schedule.");
    }
  }

  async function handleSaveClassScheduleEntries(
    nextEntries: ClassScheduleEntryPayload[],
    noticeMessage: string,
    nextTimings?: readonly CustomTimingRow[],
  ): Promise<boolean> {
    if (!selectedClass) return false;
    setError(null);
    try {
      await saveTimetableMutation.mutateAsync({
        entries: nextEntries,
        ...(nextTimings ? { timings: nextTimings } : {}),
      });
      setNotice(noticeMessage);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save schedule.");
      return false;
    }
  }

  if (authQuery.isLoading || (user && classesQuery.isLoading)) {
    return <LoadingScreen message="Loading your classes..." />;
  }

  if (!user) {
    return (
      <section className="card stack sc-enter">
        <h1 className="page-title" style={{ margin: 0 }}>
          Classes
        </h1>
        <p className="muted" style={{ margin: 0 }}>
          Sign in to open your joined classes, scan a class QR code, or chat with your classmates.
        </p>
        <div>
          <SignInButton next="/classes" label="Sign In to Open Classes" />
        </div>
      </section>
    );
  }

  const effectiveError =
    error ?? (classesQuery.error instanceof Error ? classesQuery.error.message : null);

  if (!selectedClass) {
    return (
      <ClassesListView
        user={user}
        classes={classes}
        catalog={catalog}
        error={effectiveError}
        notice={notice}
        showCreateModal={showCreateModal}
        showJoinModal={showJoinModal}
        onOpenCreate={() => setShowCreateModal(true)}
        onCloseCreate={() => setShowCreateModal(false)}
        onOpenJoin={() => setShowJoinModal(true)}
        onCloseJoin={() => setShowJoinModal(false)}
        onSelectClass={(cls) => {
          setSelectedClassId(cls.id);
          setActiveTab("chat");
          setNotice(null);
          setError(null);
          router.replace(`/classes?classId=${encodeURIComponent(cls.id)}`, { scroll: false });
        }}
        onCreated={async (newId) => {
          setShowCreateModal(false);
          setNotice("Class created! Student & Teacher QR codes are ready inside your class.");
          await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
          setSelectedClassId(newId);
          router.replace(`/classes?classId=${encodeURIComponent(newId)}`, { scroll: false });
        }}
        onJoined={async (joinedId, msg) => {
          setShowJoinModal(false);
          setNotice(msg);
          await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
          setSelectedClassId(joinedId);
          router.replace(`/classes?classId=${encodeURIComponent(joinedId)}`, { scroll: false });
        }}
      />
    );
  }

  const leftNavButtons: ReadonlyArray<{ id: ClassWorkspaceTab; label: string; subtitle: string }> =
    [
      { id: "notes", label: "Notes", subtitle: `${selectedClass.fileCount ?? 0} files` },
      {
        id: "schedule",
        label: "Schedule",
        subtitle: `${selectedClass.timetableEntries.length} slots`,
      },
      { id: "events", label: "Events", subtitle: `${selectedClass.eventCount ?? 0} active` },
      { id: "assignments", label: "Assignments", subtitle: "Tasks" },
    ];

  const canAttachInChat =
    user.role === "admin" ||
    selectedClass.isTeacherInClass ||
    selectedClass.permissions.whoCanPostResources === "everyone" ||
    (selectedClass.permissions.whoCanPostResources === "teachers_cr" && selectedClass.isCrInClass);

  return (
    <div
      className="stack sc-step-enter sc-classes-shell"
      key={`class-room-${selectedClass.id}`}
      style={{ gap: "10px", paddingBottom: "84px" }}
    >
      <section
        className="card row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
          padding: "10px 14px",
        }}
      >
        <div className="row" style={{ gap: "12px", alignItems: "center", minWidth: 0 }}>
          <button
            type="button"
            className="btn btn--secondary"
            style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
            onClick={() => {
              setSelectedClassId(null);
              router.replace("/classes", { scroll: false });
            }}
            aria-label="Back to all classes"
          >
            ← Classes
          </button>
          <ClassAvatar name={selectedClass.name} logoUrl={selectedClass.logoUrl} size={46} />
          <div style={{ minWidth: 0 }}>
            <div className="row" style={{ alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <h1 className="page-title" style={{ margin: 0, fontSize: "1.18rem" }}>
                {selectedClass.name}
              </h1>
              {selectedClass.isTeacherInClass ? (
                <span className="badge badge--ok">Teacher</span>
              ) : selectedClass.isCrInClass ? (
                <span className="badge badge--ok">CR</span>
              ) : null}
            </div>
            <div className="muted" style={{ fontSize: "0.8rem" }}>
              {selectedClass.teachers.map((t) => t.displayName).join(", ") || "Class Teacher"} ·{" "}
              {selectedClass.memberCount ?? 0} students
              {selectedClass.cr ? ` · CR: ${selectedClass.cr.displayName}` : ""}
            </div>
          </div>
        </div>

        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              setRenameDraft(selectedClass.name);
              setRenameModalOpen(true);
            }}
          >
            Rename
          </button>
          {selectedClass.isTeacherInClass && (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => {
                const prefs = teacherProfileQuery.data?.teachingPreferences;
                const forClass = prefs?.subjectsByClass?.[selectedClass.id];
                const fallbackSingle =
                  prefs && prefs.subjects.length === 1 ? [...prefs.subjects] : [];
                setClassSubjectsDraft(
                  forClass && forClass.length > 0 ? [...forClass] : fallbackSingle,
                );
                setSubjectsModalOpen(true);
              }}
            >
              My Subjects
            </button>
          )}
          <button type="button" className="btn btn--secondary" onClick={() => setShowQrModal(true)}>
            Invite &amp; QR
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            onClick={() => {
              void queryClient.invalidateQueries({ queryKey: queryKeys.classes });
              setShowSettingsModal(true);
            }}
          >
            Class Info &amp; Members
          </button>
        </div>
      </section>

      {effectiveError ? <div className="sc-alert sc-alert--error">{effectiveError}</div> : null}
      {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}

      <div className="sc-class-workspace">
        <aside className="card stack" style={{ gap: "8px", alignSelf: "start" }}>
          <div
            className="muted"
            style={{
              fontSize: "0.74rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
            }}
          >
            Class Sections
          </div>
          {leftNavButtons.map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => {
                if (btn.id === "schedule") {
                  setSchedulePopupOpen(true);
                } else if (btn.id === "notes") {
                  setNotesPopupOpen(true);
                } else if (btn.id === "assignments") {
                  setAssignmentsPopupOpen(true);
                } else {
                  setActiveTab(btn.id);
                }
              }}
              className={`btn ${(
                btn.id === "schedule"
                  ? schedulePopupOpen
                  : btn.id === "notes"
                    ? notesPopupOpen
                    : btn.id === "assignments"
                      ? assignmentsPopupOpen
                      : activeTab === btn.id
              )
                ? "sc-btn-primary"
                : "btn--secondary"}`}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                width: "100%",
                height: "auto",
                lineHeight: 1.25,
                padding: "8px 10px",
                textAlign: "left",
                fontSize: "0.84rem",
              }}
            >
              <span style={{ fontWeight: 600 }}>{btn.label}</span>
              <span style={{ fontSize: "0.72rem", opacity: 0.78, whiteSpace: "nowrap" }}>
                {btn.subtitle}
              </span>
            </button>
          ))}
          <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "2px 0" }} />
          <button
            type="button"
            className={`btn ${activeTab === "chat" ? "sc-btn-primary" : "btn--ghost"}`}
            style={{
              justifyContent: "flex-start",
              width: "100%",
              padding: "8px 10px",
              fontSize: "0.84rem",
            }}
            onClick={() => setActiveTab("chat")}
          >
            💬 Class Chat
          </button>
        </aside>

        <section
          className="card stack"
          style={{
            height: "clamp(260px, calc(100vh - 280px), 460px)",
            minHeight: "260px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            overflowY: "auto",
            padding: "14px 16px",
          }}
        >
          {activeTab === "chat" ? (
            <ClassChatPanel
              selectedClass={selectedClass}
              currentUserId={user.id}
              messages={messagesQuery.data?.messages ?? []}
              loadingMessages={messagesQuery.isLoading}
              canSendMessages={messagesQuery.data?.canSendMessages ?? true}
              canAttachInChat={canAttachInChat}
              sendingMsg={sendMsgMutation.isPending}
              onSendMessage={async (body, attachment) => {
                setError(null);
                try {
                  await sendMsgMutation.mutateAsync({ body, attachment });
                  return true;
                } catch {
                  return false;
                }
              }}
              onError={setError}
            />
          ) : (
            <ClassEventsPanel
              selectedClass={selectedClass}
              userRole={user.role}
              classEvents={eventsQuery.data ?? []}
              onCreated={async (createdTitle) => {
                setNotice(`Created event "${createdTitle}" for ${selectedClass.name}.`);
                await queryClient.invalidateQueries({
                  queryKey: queryKeys.classEvents(selectedClass.id),
                });
                await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
              }}
              onError={setError}
            />
          )}
        </section>
      </div>

      {notesPopupOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedClass.name} Notes`}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(5, 8, 22, 0.78)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9500,
              padding: "16px",
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setNotesPopupOpen(false);
            }}
          >
            <div
              className="card stack sc-enter"
              style={{
                width: "min(1180px, 96vw)",
                maxHeight: "92vh",
                overflowY: "auto",
                padding: "18px 20px",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "12px" }}
              >
                <strong style={{ fontSize: "1.05rem" }}>{selectedClass.name} — Notes</strong>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setNotesPopupOpen(false)}
                >
                  Cancel
                </button>
              </div>
              <ClassNotesPanel
                classId={selectedClass.id}
                classNameTitle={selectedClass.name}
                branchId={selectedClass.branchId}
                classNotes={notesQuery.data ?? []}
              />
            </div>
          </div>,
          document.body,
        )}

      {assignmentsPopupOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedClass.name} Assignments`}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(5, 8, 22, 0.78)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9500,
              padding: "16px",
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setAssignmentsPopupOpen(false);
            }}
          >
            <div
              className="card stack sc-enter"
              style={{
                width: "min(1180px, 96vw)",
                maxHeight: "92vh",
                overflowY: "auto",
                padding: "18px 20px",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "12px" }}
              >
                <strong style={{ fontSize: "1.05rem" }}>{selectedClass.name} — Assignments</strong>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setAssignmentsPopupOpen(false)}
                >
                  Cancel
                </button>
              </div>
              <AssignmentsWorkspace initialClassId={selectedClass.id} />
            </div>
          </div>,
          document.body,
        )}

      {schedulePopupOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedClass.name} Schedule`}
            style={{
              position: "fixed",
              inset: 0,
              background: "rgba(5, 8, 22, 0.78)",
              backdropFilter: "blur(8px)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              zIndex: 9500,
              padding: "16px",
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setSchedulePopupOpen(false);
            }}
          >
            <div
              className="card stack sc-enter"
              style={{
                width: "min(1260px, 96vw)",
                maxHeight: "92vh",
                overflowY: "auto",
                padding: "18px 20px",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "12px" }}
              >
                <strong style={{ fontSize: "1.05rem" }}>{selectedClass.name} — Schedule</strong>
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => setSchedulePopupOpen(false)}
                >
                  Cancel
                </button>
              </div>
              <ClassScheduleGrid
                classId={selectedClass.id}
                classNameTitle={selectedClass.name}
                entries={selectedClass.timetableEntries}
                serverTimings={selectedClass.timetableTimings}
                canModify={
                  selectedClass.isTeacherInClass ||
                  selectedClass.isCrInClass ||
                  user.role === "admin"
                }
                uploading={uploadingTimetable}
                uploadStage={uploadStage}
                saving={saveTimetableMutation.isPending}
                onUploadFile={(e) => void handleTimetableUpload(e)}
                onSaveEntries={handleSaveClassScheduleEntries}
              />
            </div>
          </div>,
          document.body,
        )}

      {showQrModal && (
        <ClassInviteQrModal
          classId={selectedClass.id}
          className={selectedClass.name}
          onClose={() => setShowQrModal(false)}
        />
      )}
      {showSettingsModal && (
        <ClassSettingsModal
          cls={selectedClass}
          currentUserId={user.id}
          catalog={catalog}
          onClose={() => setShowSettingsModal(false)}
          onUpdated={async () => {
            await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
          }}
          onDeleted={async () => {
            setShowSettingsModal(false);
            setNotice(`Deleted "${selectedClass.name}".`);
            setSelectedClassId(null);
            router.replace("/classes", { scroll: false });
            await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
          }}
          onLeft={async () => {
            const leftId = selectedClass.id;
            setShowSettingsModal(false);
            setNotice(`You left "${selectedClass.name}".`);
            setSelectedClassId(null);
            router.replace("/classes", { scroll: false });
            queryClient.removeQueries({ queryKey: queryKeys.classMessages(leftId) });
            queryClient.removeQueries({ queryKey: queryKeys.classNotes(leftId) });
            queryClient.removeQueries({ queryKey: queryKeys.classEvents(leftId) });
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: queryKeys.classes }),
              queryClient.invalidateQueries({ queryKey: queryKeys.timetable }),
            ]);
          }}
        />
      )}
      {pendingTimetableConfirm && (
        <ScheduleConfirmModal
          title="Apply this schedule?"
          summary={`Extracted ${pendingTimetableConfirm.items.length} periods from "${pendingTimetableConfirm.sourceName ?? "uploaded file"}". Confirm to apply it to ${selectedClass.name}.`}
          aiPowered={pendingTimetableConfirm.aiPowered}
          aiBadgeLabel="AI Extracted"
          items={pendingTimetableConfirm.items}
          busy={saveTimetableMutation.isPending}
          onCancel={() => setPendingTimetableConfirm(null)}
          onConfirm={() => void handleConfirmTimetableUpload()}
        />
      )}
      {renameModalOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Rename group"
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
          <div className="card stack sc-enter" style={{ width: "100%", maxWidth: "420px" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="card__title" style={{ margin: 0 }}>
                Rename Group
              </h3>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setRenameModalOpen(false)}
              >
                Close
              </button>
            </div>
            <input
              type="text"
              className="input sc-input"
              aria-label="New group name"
              minLength={2}
              maxLength={120}
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
            />
            {selectedClass.personalAlias && selectedClass.originalName ? (
              <button
                type="button"
                className="btn btn--ghost text-xs"
                style={{ alignSelf: "flex-start" }}
                disabled={renameBusy}
                onClick={async () => {
                  setRenameBusy(true);
                  const res = await updateClassRoom(selectedClass.id, {
                    name: selectedClass.originalName!,
                    scope: "personal",
                  });
                  setRenameBusy(false);
                  if (res.ok) {
                    setRenameModalOpen(false);
                    setNotice("Personal group name reset.");
                    await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
                  } else {
                    setError(res.error.message);
                  }
                }}
              >
                Reset to original ({selectedClass.originalName})
              </button>
            ) : null}
            <div
              className="row"
              style={{ justifyContent: "flex-end", gap: "8px", flexWrap: "wrap" }}
            >
              <button
                type="button"
                className="btn btn--secondary"
                disabled={renameBusy || renameDraft.trim().length < 2}
                onClick={async () => {
                  setRenameBusy(true);
                  const res = await updateClassRoom(selectedClass.id, {
                    name: renameDraft.trim(),
                    scope: "personal",
                  });
                  setRenameBusy(false);
                  if (res.ok) {
                    setRenameModalOpen(false);
                    setNotice("Renamed for you only.");
                    await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
                  } else {
                    setError(res.error.message);
                  }
                }}
              >
                {selectedClass.isTeacherInClass ||
                (selectedClass.isCrInClass &&
                  (selectedClass.permissions.whoCanEditInfo === "teachers_cr" ||
                    selectedClass.permissions.whoCanEditInfo === "everyone"))
                  ? "Only for me"
                  : "Save"}
              </button>
              {(selectedClass.isTeacherInClass ||
                (selectedClass.isCrInClass &&
                  (selectedClass.permissions.whoCanEditInfo === "teachers_cr" ||
                    selectedClass.permissions.whoCanEditInfo === "everyone"))) && (
                <button
                  type="button"
                  className="btn sc-btn-primary"
                  disabled={renameBusy || renameDraft.trim().length < 2}
                  onClick={async () => {
                    setRenameBusy(true);
                    const res = await updateClassRoom(selectedClass.id, {
                      name: renameDraft.trim(),
                      scope: "class",
                    });
                    setRenameBusy(false);
                    if (res.ok) {
                      setRenameModalOpen(false);
                      setNotice("Renamed for everyone in class.");
                      await queryClient.invalidateQueries({ queryKey: queryKeys.classes });
                    } else {
                      setError(res.error.message);
                    }
                  }}
                >
                  For everyone in class
                </button>
              )}
            </div>
          </div>
        </div>,
          document.body,
        )}
      {subjectsModalOpen &&
        selectedClass.isTeacherInClass &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Select subjects you teach"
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
          <div className="card stack sc-enter" style={{ width: "100%", maxWidth: "460px" }}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <h3 className="card__title" style={{ margin: 0 }}>
                Subjects — {selectedClass.name}
              </h3>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setSubjectsModalOpen(false)}
              >
                Close
              </button>
            </div>
            {(() => {
              const availableClassSubjects = extractScheduleSubjectsFromEntries(
                selectedClass.classSubjects ?? [],
                selectedClass.timetableEntries,
              );
              if (availableClassSubjects.length === 0) {
                return (
                  <p className="muted" style={{ margin: 0, fontSize: "0.86rem" }}>
                    Schedule not set yet for {selectedClass.name}. Upload a schedule or contact the
                    class admin/CR.
                  </p>
                );
              }
              return (
                <div className="row" style={{ gap: "0.45rem", flexWrap: "wrap" }}>
                  {availableClassSubjects.map((subj) => {
                    const selected = classSubjectsDraft.some(
                      (s) => s.toLowerCase() === subj.toLowerCase(),
                    );
                    return (
                      <button
                        key={subj}
                        type="button"
                        className={`btn ${selected ? "sc-btn-primary" : "btn--secondary"} !min-h-8 !px-2.5 !py-1 text-xs`}
                        onClick={() =>
                          setClassSubjectsDraft((prev) =>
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
              );
            })()}
            <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setSubjectsModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn sc-btn-primary"
                disabled={classSubjectsBusy}
                onClick={async () => {
                  const prefs = teacherProfileQuery.data?.teachingPreferences;
                  const nextByClass: Record<string, readonly string[]> = {
                    ...(prefs?.subjectsByClass ?? {}),
                    [selectedClass.id]: classSubjectsDraft,
                  };
                  const union = Array.from(
                    new Map(
                      Object.values(nextByClass)
                        .flat()
                        .map((s) => [s.toLowerCase(), s]),
                    ).values(),
                  );
                  setClassSubjectsBusy(true);
                  const res = await updateUserProfile({
                    teachingPreferences: {
                      subjects: union,
                      subjectsByClass: nextByClass,
                      classIds: prefs?.classIds ? [...prefs.classIds] : undefined,
                      classesCustomized: prefs?.classesCustomized,
                    },
                  });
                  setClassSubjectsBusy(false);
                  if (res.ok) {
                    setSubjectsModalOpen(false);
                    setNotice(`Updated subjects for ${selectedClass.name}.`);
                    await queryClient.invalidateQueries({ queryKey: ["sc-teacher-profile"] });
                  } else {
                    setError(res.error.message);
                  }
                }}
              >
                {classSubjectsBusy ? "Saving…" : "Confirm"}
              </button>
            </div>
          </div>
        </div>,
          document.body,
        )}
    </div>
  );
}

export default function ClassesPage() {
  return (
    <EnsureQueryProvider>
      <Suspense fallback={<LoadingScreen message="Loading classes workspace..." />}>
        <ClassesWorkspaceContent />
      </Suspense>
    </EnsureQueryProvider>
  );
}
