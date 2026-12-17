"use client";

import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  ClassMessageDto,
  ClassRoomDto,
  EventDto,
  EventTypeDto,
  LibraryResourceDto,
} from "@smartcampus/contracts";
import {
  createEvent,
  fetchClasses,
  fetchClassMessages,
  fetchCurrentUser,
  fetchEvents,
  fetchLibraryResources,
  fetchOnboardingCatalog,
  saveClassTimetableEntries,
  sendClassMessage,
  uploadClassTimetableFile,
} from "../../lib/api";
import { LoadingScreen } from "../../components/LoadingScreen";
import { NotesWorkspace } from "../../components/NotesWorkspace";
import { SignInButton } from "../../components/SignInButton";
import {
  ScheduleConfirmModal,
  type ScheduleConfirmItem,
} from "../../components/ScheduleConfirmModal";
import { ClassCreateModal } from "../../components/classes/ClassCreateModal";
import { ClassInviteQrModal } from "../../components/classes/ClassInviteQrModal";
import { ClassJoinModal } from "../../components/classes/ClassJoinModal";
import { ClassSettingsModal } from "../../components/classes/ClassSettingsModal";
import { AssignmentsWorkspace } from "../../components/AssignmentsWorkspace";

type ClassWorkspaceTab = "chat" | "notes" | "schedule" | "events" | "assignments";

function parseWorkspaceTab(raw: string | null): ClassWorkspaceTab {
  if (raw === "notes" || raw === "events" || raw === "assignments" || raw === "schedule") {
    return raw;
  }
  if (raw === "timetable") {
    return "schedule";
  }
  return "chat";
}

function ClassAvatar({
  name,
  logoUrl,
  size = 44,
}: {
  readonly name: string;
  readonly logoUrl: string | null;
  readonly size?: number;
}) {
  if (logoUrl) {
    return (
      <img
        src={logoUrl}
        alt={name}
        width={size}
        height={size}
        style={{
          width: size,
          height: size,
          borderRadius: "12px",
          objectFit: "cover",
          border: "1px solid var(--border)",
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "12px",
        background: "linear-gradient(135deg, #0ea5e9, #6366f1)",
        color: "#ffffff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: size > 40 ? "1.05rem" : "0.86rem",
        flexShrink: 0,
      }}
    >
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}

function ClassesWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClassId = searchParams.get("classId");
  const queryTab = parseWorkspaceTab(searchParams.get("tab"));

  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [classes, setClasses] = useState<ClassRoomDto[]>([]);
  const [catalog, setCatalog] = useState<AcademicCatalogPayload | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(queryClassId);
  const [activeTab, setActiveTab] = useState<ClassWorkspaceTab>(queryTab);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Inline Class Event Creation state
  const [showClassEventForm, setShowClassEventForm] = useState(false);
  const [classEventTitle, setClassEventTitle] = useState("");
  const [classEventType, setClassEventType] = useState<EventTypeDto>("academic");
  const [classEventDate, setClassEventDate] = useState("");
  const [classEventTime, setClassEventTime] = useState("09:30");
  const [classEventLocation, setClassEventLocation] = useState("");
  const [classEventDesc, setClassEventDesc] = useState("");
  const [creatingClassEvent, setCreatingClassEvent] = useState(false);

  // Class Chat state
  const [messages, setMessages] = useState<ClassMessageDto[]>([]);
  const [canSendMessages, setCanSendMessages] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [sendingMsg, setSendingMsg] = useState(false);
  const [showComposerMenu, setShowComposerMenu] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    name: string;
    url: string;
    type: string;
  } | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);

  function scrollMessagesToBottom() {
    window.setTimeout(() => {
      const box = messagesScrollRef.current;
      if (box) {
        box.scrollTop = box.scrollHeight;
      }
    }, 50);
  }

  // Class resource panels state
  const [classNotes, setClassNotes] = useState<LibraryResourceDto[]>([]);
  const [classEvents, setClassEvents] = useState<EventDto[]>([]);
  const [uploadingTimetable, setUploadingTimetable] = useState(false);
  const [pendingTimetableConfirm, setPendingTimetableConfirm] = useState<{
    sourceName: string | null;
    aiPowered: boolean;
    entries: Array<{
      day: string;
      timeSlot: string;
      subject: string;
      room?: string | null;
      teacherName?: string | null;
    }>;
    items: ScheduleConfirmItem[];
  } | null>(null);
  const [applyingTimetable, setApplyingTimetable] = useState(false);
  const [showManualSlotForm, setShowManualSlotForm] = useState(false);
  const [editingSlotIndex, setEditingSlotIndex] = useState<number | null>(null);
  const [manualSlotDay, setManualSlotDay] = useState("Monday");
  const [manualSlotTime, setManualSlotTime] = useState("09:00-10:00");
  const [manualSlotSubject, setManualSlotSubject] = useState("");
  const [manualSlotTeacher, setManualSlotTeacher] = useState("");
  const [manualSlotRoom, setManualSlotRoom] = useState("");
  const [savingManualTimetable, setSavingManualTimetable] = useState(false);

  async function refreshAll(targetSelectId?: string | null) {
    setError(null);
    const me = await fetchCurrentUser();
    if (!me.ok) {
      setUser(null);
      setLoading(false);
      return;
    }
    setUser(me.data.user);

    const [clsRes, catRes] = await Promise.all([fetchClasses(), fetchOnboardingCatalog()]);
    if (clsRes.ok) {
      setClasses(clsRes.data.classes);
      if (targetSelectId !== undefined) {
        setSelectedClassId(targetSelectId);
      }
    } else {
      setError(clsRes.error.message);
    }
    if (catRes.ok) setCatalog(catRes.data);
    setLoading(false);
  }

  useEffect(() => {
    void refreshAll(queryClassId);
  }, []);

  useEffect(() => {
    if (queryClassId) {
      setSelectedClassId(queryClassId);
    }
    const rawTab = searchParams.get("tab");
    if (rawTab) {
      setActiveTab(parseWorkspaceTab(rawTab));
    }
  }, [queryClassId, searchParams]);

  const selectedClass = useMemo(
    () => classes.find((c) => c.id === selectedClassId) ?? null,
    [classes, selectedClassId],
  );

  async function loadMessages(classId: string) {
    setLoadingMessages(true);
    const res = await fetchClassMessages(classId);
    setLoadingMessages(false);
    if (res.ok) {
      setMessages(res.data.messages);
      setCanSendMessages(res.data.canSendMessages);
      scrollMessagesToBottom();
    }
  }

  async function loadPanelResources(cls: ClassRoomDto, tab: ClassWorkspaceTab) {
    if (tab === "notes") {
      const res = await fetchLibraryResources({
        ...(cls.branchId ? { branchId: cls.branchId } : {}),
      });
      if (res.ok) {
        const filtered = res.data.resources.filter((r) => !r.classId || r.classId === cls.id);
        setClassNotes(filtered);
      }
    } else if (tab === "events") {
      const res = await fetchEvents({
        ...(cls.branchId ? { branchId: cls.branchId } : {}),
        limit: 50,
      });
      if (res.ok) {
        setClassEvents(
          res.data.events.filter(
            (e) => e.classId === cls.id || (!e.classId && e.branchId === cls.branchId),
          ),
        );
      }
    }
  }

  useEffect(() => {
    if (!selectedClass) return;
    void loadMessages(selectedClass.id);
    if (activeTab !== "chat" && activeTab !== "schedule") {
      void loadPanelResources(selectedClass, activeTab);
    }
  }, [selectedClass?.id, activeTab]);

  function openClass(cls: ClassRoomDto) {
    setSelectedClassId(cls.id);
    setActiveTab("chat");
    setNotice(null);
    setError(null);
    router.replace(`/classes?classId=${encodeURIComponent(cls.id)}`, { scroll: false });
  }

  function backToList() {
    setSelectedClassId(null);
    setShowComposerMenu(false);
    router.replace("/classes", { scroll: false });
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    if (!selectedClass) return;
    const bodyText =
      draftText.trim() || (pendingAttachment ? `Shared ${pendingAttachment.name}` : "");
    if (!bodyText) return;

    setError(null);
    setSendingMsg(true);
    const res = await sendClassMessage(selectedClass.id, {
      body: bodyText,
      ...(pendingAttachment
        ? {
            attachmentUrl: pendingAttachment.url,
            attachmentName: pendingAttachment.name,
            attachmentType: pendingAttachment.type,
          }
        : {}),
    });
    setSendingMsg(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setDraftText("");
    setPendingAttachment(null);
    setShowComposerMenu(false);
    setMessages((prev) => [...prev, res.data.message]);
    scrollMessagesToBottom();
  }

  async function handleAttachFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 900 * 1024) {
      setError("Chat attachments must be 900 KB or smaller. Use Notes for large PDFs.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setPendingAttachment({
        name: file.name,
        url: String(reader.result),
        type: file.type.startsWith("image/") ? "image" : "file",
      });
      setShowComposerMenu(false);
    };
    reader.readAsDataURL(file);
  }

  async function handleTimetableUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedClass) return;
    setError(null);
    setNotice(null);
    setUploadingTimetable(true);
    const res = await uploadClassTimetableFile(selectedClass.id, file, { previewOnly: true });
    setUploadingTimetable(false);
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
    setPendingTimetableConfirm({
      sourceName: res.data.sourceName ?? file.name,
      aiPowered: Boolean(res.data.aiPowered),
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
    setApplyingTimetable(true);
    setError(null);
    const res = await saveClassTimetableEntries(selectedClass.id, {
      sourceName: pendingTimetableConfirm.sourceName,
      entries: pendingTimetableConfirm.entries,
    });
    setApplyingTimetable(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setPendingTimetableConfirm(null);
    setNotice(`Applied schedule for ${selectedClass.name}.`);
    await refreshAll(selectedClass.id);
  }

  async function handleSaveManualTimetableSlot(e: FormEvent) {
    e.preventDefault();
    if (!selectedClass || !manualSlotSubject.trim()) return;
    setSavingManualTimetable(true);
    setError(null);
    const entry = {
      day: manualSlotDay,
      timeSlot: manualSlotTime.trim() || "09:00-10:00",
      subject: manualSlotSubject.trim(),
      room: manualSlotRoom.trim() || null,
      teacherName: manualSlotTeacher.trim() || null,
    };
    const existing = selectedClass.timetableEntries.map((item) => ({
      day: item.day,
      timeSlot: item.timeSlot,
      subject: item.subject,
      room: item.room ?? null,
      teacherName: item.teacherName ?? null,
    }));
    const nextEntries =
      editingSlotIndex !== null && existing[editingSlotIndex]
        ? existing.map((item, idx) => (idx === editingSlotIndex ? entry : item))
        : [...existing, entry];

    const res = await saveClassTimetableEntries(selectedClass.id, { entries: nextEntries });
    setSavingManualTimetable(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setShowManualSlotForm(false);
    setEditingSlotIndex(null);
    setManualSlotSubject("");
    setManualSlotTeacher("");
    setManualSlotRoom("");
    setNotice(`Updated schedule for ${selectedClass.name}.`);
    await refreshAll(selectedClass.id);
  }

  async function handleDeleteManualTimetableSlot(index: number) {
    if (!selectedClass) return;
    setSavingManualTimetable(true);
    setError(null);
    const nextEntries = selectedClass.timetableEntries
      .filter((_, idx) => idx !== index)
      .map((item) => ({
        day: item.day,
        timeSlot: item.timeSlot,
        subject: item.subject,
        room: item.room ?? null,
        teacherName: item.teacherName ?? null,
      }));
    const res = await saveClassTimetableEntries(selectedClass.id, { entries: nextEntries });
    setSavingManualTimetable(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    setShowManualSlotForm(false);
    setEditingSlotIndex(null);
    setNotice(`Removed schedule slot from ${selectedClass.name}.`);
    await refreshAll(selectedClass.id);
  }

  if (loading) {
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

  const canCreateClass = user.role === "teacher";

  // ---------------------------------------------------------------------------
  // 1. Classes List View (smoothly transitions into selected class)
  // ---------------------------------------------------------------------------
  if (!selectedClass) {
    return (
      <div className="stack sc-step-enter" key="classes-list">
        <section
          className="card row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
          }}
        >
          <div>
            <h1 className="page-title" style={{ margin: 0 }}>
              Classes
            </h1>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>
              {canCreateClass
                ? "Create your class groups, share Student or Teacher QR invites, and appoint a Class CR."
                : "Open a class workspace for group chat, notes, schedule, events, and assignments."}
            </p>
          </div>
          <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setShowJoinModal(true)}
            >
              + Join via Code / QR
            </button>
            {canCreateClass && (
              <button
                type="button"
                className="btn sc-btn-primary"
                onClick={() => setShowCreateModal(true)}
              >
                + Create Class
              </button>
            )}
          </div>
        </section>

        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
        {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}

        {classes.length === 0 ? (
          <section className="card stack" style={{ textAlign: "center", padding: "36px 24px" }}>
            <h2 className="card__title" style={{ margin: 0 }}>
              No classes yet
            </h2>
            <p className="muted" style={{ margin: "4px auto 0", maxWidth: "460px" }}>
              {canCreateClass
                ? "Create your first class using + Create Class above to generate invite links, QR codes, and a class space."
                : "Join a class using + Join via Code / QR above from your teacher or CR."}
            </p>
          </section>
        ) : (
          <div className="grid-2">
            {classes.map((cls) => (
              <button
                key={cls.id}
                type="button"
                onClick={() => openClass(cls)}
                className="card stack sc-hover-lift"
                style={{
                  textAlign: "left",
                  cursor: "pointer",
                  width: "100%",
                  border: "1px solid var(--border)",
                  transition: "transform 160ms ease, border-color 160ms ease",
                }}
              >
                <div
                  className="row"
                  style={{ justifyContent: "space-between", alignItems: "center", gap: "12px" }}
                >
                  <div className="row" style={{ gap: "12px", alignItems: "center", minWidth: 0 }}>
                    <ClassAvatar name={cls.name} logoUrl={cls.logoUrl} size={48} />
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: "block", fontSize: "1.05rem" }}>{cls.name}</strong>
                      <div className="muted" style={{ fontSize: "0.82rem" }}>
                        {cls.branchName ?? cls.collegeName ?? "Campus Class"}
                        {cls.semesterLabel ? ` · ${cls.semesterLabel}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className="badge badge--ok">Open →</span>
                </div>

                {cls.description ? (
                  <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                    {cls.description}
                  </p>
                ) : null}

                <div
                  className="row"
                  style={{
                    justifyContent: "space-between",
                    alignItems: "center",
                    fontSize: "0.8rem",
                  }}
                >
                  <span className="muted">
                    Teacher: {cls.classTeacher?.displayName ?? "Faculty"}
                    {cls.cr ? ` · CR: ${cls.cr.displayName}` : ""}
                  </span>
                  <span className="badge badge--pending">{cls.memberCount ?? 0} students</span>
                </div>
              </button>
            ))}
          </div>
        )}

        {showCreateModal && (
          <ClassCreateModal
            catalog={catalog}
            defaultBranchId={user.branchIds[0] ?? ""}
            onClose={() => setShowCreateModal(false)}
            onCreated={async (newId) => {
              setShowCreateModal(false);
              setNotice("Class created! Student & Teacher QR codes are ready inside your class.");
              await refreshAll(newId);
              router.replace(`/classes?classId=${encodeURIComponent(newId)}`, { scroll: false });
            }}
          />
        )}

        {showJoinModal && (
          <ClassJoinModal
            userRole={user.role}
            onClose={() => setShowJoinModal(false)}
            onJoined={async (joinedId, msg) => {
              setShowJoinModal(false);
              setNotice(msg);
              await refreshAll(joinedId);
              router.replace(`/classes?classId=${encodeURIComponent(joinedId)}`, { scroll: false });
            }}
          />
        )}
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // 2. WhatsApp-Style Class Workspace (Left 4 Buttons + Group Chat + Right Composer Action)
  // ---------------------------------------------------------------------------
  const leftNavButtons: ReadonlyArray<{
    id: ClassWorkspaceTab;
    label: string;
    subtitle: string;
  }> = [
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
    <div className="stack sc-step-enter" key={`class-room-${selectedClass.id}`}>
      {/* Top WhatsApp-style Class Header */}
      <section
        className="card row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          gap: "12px",
          flexWrap: "wrap",
          padding: "14px 18px",
        }}
      >
        <div className="row" style={{ gap: "12px", alignItems: "center", minWidth: 0 }}>
          <button
            type="button"
            className="btn btn--secondary"
            style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
            onClick={backToList}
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
            style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
            onClick={() => setShowQrModal(true)}
          >
            Invite &amp; QR
          </button>
          <button
            type="button"
            className="btn btn--secondary"
            style={{ whiteSpace: "nowrap", lineHeight: 1.25 }}
            onClick={() => {
              void refreshAll(selectedClass.id);
              setShowSettingsModal(true);
            }}
          >
            Class Info &amp; Members
          </button>
        </div>
      </section>

      {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
      {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}

      {/* Main Split Workspace: Left 4 Resource Buttons + Right Chat / Active Panel */}
      <div className="sc-class-workspace">
        {/* Left Sidebar: 4 Class Workspace Buttons */}
        <aside className="card stack" style={{ gap: "8px", alignSelf: "start" }}>
          <div
            className="muted"
            style={{
              fontSize: "0.76rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
            }}
          >
            Class Sections
          </div>
          {leftNavButtons.map((btn) => {
            const isActive = activeTab === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setActiveTab(btn.id)}
                className={`btn ${isActive ? "sc-btn-primary" : "btn--secondary"}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  width: "100%",
                  height: "auto",
                  lineHeight: 1.25,
                  padding: "10px 12px",
                  textAlign: "left",
                }}
              >
                <span style={{ fontWeight: 600 }}>{btn.label}</span>
                <span style={{ fontSize: "0.74rem", opacity: 0.78, whiteSpace: "nowrap" }}>
                  {btn.subtitle}
                </span>
              </button>
            );
          })}

          <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "4px 0" }} />
          <button
            type="button"
            className={`btn ${activeTab === "chat" ? "sc-btn-primary" : "btn--ghost"}`}
            style={{ justifyContent: "flex-start", width: "100%", padding: "10px 12px" }}
            onClick={() => setActiveTab("chat")}
          >
            💬 Class Chat
          </button>
        </aside>

        {/* Right Area: WhatsApp-style Chat OR Selected Section */}
        <section
          className="card stack"
          style={{
            minHeight: "500px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          {activeTab === "chat" ? (
            <>
              <div
                ref={messagesScrollRef}
                className="stack"
                style={{
                  flex: 1,
                  overflowY: "auto",
                  maxHeight: "52vh",
                  gap: "10px",
                  paddingRight: "4px",
                }}
              >
                {loadingMessages ? (
                  <p className="muted">Loading class messages…</p>
                ) : messages.length === 0 ? (
                  <div className="list-item" style={{ textAlign: "center", padding: "32px 16px" }}>
                    <strong>Welcome to {selectedClass.name}</strong>
                    <p className="muted" style={{ margin: "6px 0 0", fontSize: "0.86rem" }}>
                      {selectedClass.description ||
                        "Send announcements, notes, and class discussions right here."}
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === user.id;
                    return (
                      <div
                        key={msg.id}
                        style={{
                          alignSelf: isMine ? "flex-end" : "flex-start",
                          maxWidth: "78%",
                          padding: "10px 13px",
                          borderRadius: isMine ? "14px 14px 4px 14px" : "14px 14px 14px 4px",
                          background: isMine
                            ? "rgba(14, 165, 233, 0.22)"
                            : "rgba(255, 255, 255, 0.06)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <div
                          className="row"
                          style={{ gap: "6px", alignItems: "center", marginBottom: "4px" }}
                        >
                          <strong style={{ fontSize: "0.8rem" }}>
                            {isMine ? "You" : msg.senderName}
                          </strong>
                          <span
                            className="badge badge--pending"
                            style={{ fontSize: "0.68rem", minHeight: "18px", padding: "0 6px" }}
                          >
                            {msg.senderRole.toUpperCase()}
                          </span>
                        </div>
                        {msg.attachmentUrl ? (
                          msg.attachmentType === "image" ? (
                            <img
                              src={msg.attachmentUrl}
                              alt={msg.attachmentName ?? "Attachment"}
                              style={{
                                maxWidth: "240px",
                                maxHeight: "180px",
                                borderRadius: "10px",
                                marginBottom: "6px",
                                display: "block",
                              }}
                            />
                          ) : (
                            <a
                              href={msg.attachmentUrl}
                              download={msg.attachmentName ?? "attachment"}
                              className="badge badge--ok"
                              style={{ marginBottom: "6px", display: "inline-block" }}
                            >
                              📎 {msg.attachmentName ?? "Download file"}
                            </a>
                          )
                        ) : null}
                        <div style={{ whiteSpace: "pre-wrap", fontSize: "0.92rem" }}>
                          {msg.body}
                        </div>
                        <div
                          className="muted"
                          style={{ fontSize: "0.7rem", textAlign: "right", marginTop: "4px" }}
                        >
                          {new Date(msg.createdAt).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* WhatsApp-style Message Composer with Right-Side Action/Attachment Button */}
              <div
                className="stack"
                style={{
                  gap: "6px",
                  paddingTop: "10px",
                  borderTop: "1px solid var(--border)",
                  position: "relative",
                }}
              >
                {pendingAttachment && (
                  <div
                    className="list-item row"
                    style={{
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "6px 10px",
                    }}
                  >
                    <span style={{ fontSize: "0.84rem" }}>📎 Ready: {pendingAttachment.name}</span>
                    <button
                      type="button"
                      className="btn btn--ghost"
                      onClick={() => setPendingAttachment(null)}
                    >
                      Remove
                    </button>
                  </div>
                )}

                {showComposerMenu && (
                  <div
                    className="card stack"
                    style={{
                      position: "absolute",
                      right: 0,
                      bottom: "100%",
                      marginBottom: "8px",
                      minWidth: "230px",
                      zIndex: 40,
                      padding: "10px",
                      gap: "6px",
                    }}
                  >
                    <label
                      className="btn btn--secondary"
                      style={{ cursor: "pointer", justifyContent: "flex-start" }}
                    >
                      📎 Attach Image / File
                      <input
                        type="file"
                        accept="image/*,.pdf,.doc,.docx,.txt"
                        style={{ display: "none" }}
                        onChange={(e) => void handleAttachFile(e)}
                      />
                    </label>
                  </div>
                )}

                {!canSendMessages ? (
                  <div
                    className="muted"
                    style={{ fontSize: "0.86rem", textAlign: "center", padding: "8px" }}
                  >
                    {selectedClass.permissions.whoCanSendMessages === "teachers_only"
                      ? "Only teachers can send messages in this class."
                      : "Only teachers and the Class CR can send messages in this class."}
                  </div>
                ) : (
                  <form
                    className="row"
                    style={{ gap: "8px", alignItems: "center" }}
                    onSubmit={(e) => void handleSendMessage(e)}
                  >
                    <input
                      className="input sc-input"
                      style={{ flex: 1 }}
                      placeholder={`Message ${selectedClass.name}…`}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                    />
                    {canAttachInChat && (
                      <button
                        type="button"
                        aria-label="Class attachment and quick actions"
                        title="Attach file or quick action"
                        className="btn btn--secondary"
                        style={{ padding: "0 12px", minWidth: "42px" }}
                        onClick={() => setShowComposerMenu((v) => !v)}
                      >
                        <svg
                          width={18}
                          height={18}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth={2}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                        </svg>
                      </button>
                    )}
                    <button
                      type="submit"
                      className="btn sc-btn-primary"
                      disabled={sendingMsg || (!draftText.trim() && !pendingAttachment)}
                    >
                      {sendingMsg ? "…" : "Send"}
                    </button>
                  </form>
                )}
              </div>
            </>
          ) : activeTab === "notes" ? (
            <div className="stack">
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center" }}
              >
                <h2 className="card__title" style={{ margin: 0 }}>
                  Class Notes — {selectedClass.name}
                </h2>
              </div>
              {classNotes.length === 0 ? (
                <p className="muted">No notes linked to this class yet.</p>
              ) : (
                <div className="stack" style={{ gap: "8px" }}>
                  {classNotes.map((n) => (
                    <div
                      key={n.id}
                      className="list-item row"
                      style={{ justifyContent: "space-between" }}
                    >
                      <div>
                        <strong>{n.generatedName ?? n.originalName}</strong>
                        <div className="muted" style={{ fontSize: "0.82rem" }}>
                          {n.subjectName ?? "Resource"}
                          {n.moduleName ? ` · ${n.moduleName}` : ""}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <NotesWorkspace initialBranchId={selectedClass.branchId ?? undefined} />
            </div>
          ) : activeTab === "schedule" ? (
            <div className="stack">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <h2 className="card__title" style={{ margin: 0 }}>
                  Class Schedule — {selectedClass.name}
                </h2>
                {(selectedClass.isTeacherInClass ||
                  selectedClass.isCrInClass ||
                  user.role === "admin") && (
                  <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
                    <label className="btn sc-btn-primary" style={{ cursor: "pointer" }}>
                      {uploadingTimetable ? "AI is thinking…" : "Upload Schedule Photo / File"}
                      <input
                        type="file"
                        accept=".txt,.csv,.md,.pdf,.doc,.docx,image/*"
                        disabled={uploadingTimetable}
                        style={{ display: "none" }}
                        onChange={(e) => void handleTimetableUpload(e)}
                      />
                    </label>
                    <button
                      type="button"
                      className="btn btn--secondary"
                      onClick={() => {
                        setEditingSlotIndex(null);
                        setManualSlotDay("Monday");
                        setManualSlotTime("09:00-10:00");
                        setManualSlotSubject("");
                        setManualSlotTeacher("");
                        setManualSlotRoom("");
                        setShowManualSlotForm((v) => !v);
                      }}
                    >
                      {showManualSlotForm ? "Cancel" : "+ Add Period"}
                    </button>
                  </div>
                )}
              </div>

              {uploadingTimetable && (
                <div
                  className="list-item row"
                  role="status"
                  aria-live="polite"
                  style={{
                    alignItems: "center",
                    gap: "0.6rem",
                    borderColor: "rgba(45, 212, 191, 0.45)",
                    background: "rgba(20, 184, 166, 0.12)",
                  }}
                >
                  <span className="sc-btn-spinner" aria-hidden="true" />
                  <strong>AI is thinking… extracting periods from uploaded schedule</strong>
                </div>
              )}

              {showManualSlotForm &&
                (selectedClass.isTeacherInClass ||
                  selectedClass.isCrInClass ||
                  user.role === "admin") && (
                  <form
                    className="list-item stack"
                    style={{ gap: "10px", padding: "14px" }}
                    onSubmit={(e) => void handleSaveManualTimetableSlot(e)}
                  >
                    <strong>
                      {editingSlotIndex !== null ? "Edit Period" : "Add Schedule Period"}
                    </strong>
                    <div className="grid-2">
                      <label className="sc-field">
                        <span className="sc-field__label">Day</span>
                        <select
                          className="select sc-input"
                          value={manualSlotDay}
                          onChange={(e) => setManualSlotDay(e.target.value)}
                        >
                          {["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map(
                            (d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Time Slot</span>
                        <input
                          type="text"
                          className="input sc-input"
                          placeholder="09:00-10:00"
                          value={manualSlotTime}
                          onChange={(e) => setManualSlotTime(e.target.value)}
                          required
                        />
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Subject</span>
                        <input
                          type="text"
                          className="input sc-input"
                          placeholder="e.g. Machine Learning (AI301)"
                          value={manualSlotSubject}
                          onChange={(e) => setManualSlotSubject(e.target.value)}
                          required
                        />
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Teacher / Room (optional)</span>
                        <div className="row" style={{ gap: "6px" }}>
                          <input
                            type="text"
                            className="input sc-input"
                            placeholder="Teacher"
                            value={manualSlotTeacher}
                            onChange={(e) => setManualSlotTeacher(e.target.value)}
                          />
                          <input
                            type="text"
                            className="input sc-input"
                            placeholder="Room"
                            value={manualSlotRoom}
                            onChange={(e) => setManualSlotRoom(e.target.value)}
                          />
                        </div>
                      </label>
                    </div>
                    <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                      {editingSlotIndex !== null && (
                        <button
                          type="button"
                          className="btn btn--danger"
                          disabled={savingManualTimetable}
                          onClick={() => void handleDeleteManualTimetableSlot(editingSlotIndex)}
                        >
                          Remove
                        </button>
                      )}
                      <button
                        type="submit"
                        className="btn sc-btn-primary"
                        disabled={savingManualTimetable}
                      >
                        {savingManualTimetable ? "Saving…" : "Save Period"}
                      </button>
                    </div>
                  </form>
                )}

              {selectedClass.timetableEntries.length === 0 ? (
                <p className="muted">No class schedule uploaded yet.</p>
              ) : (
                <div className="stack" style={{ gap: "8px" }}>
                  {selectedClass.timetableEntries.map((slot, i) => {
                    const canModify =
                      selectedClass.isTeacherInClass ||
                      selectedClass.isCrInClass ||
                      user.role === "admin";
                    return (
                      <div
                        key={`${slot.day}-${slot.timeSlot}-${i}`}
                        className="list-item row"
                        style={{ justifyContent: "space-between", alignItems: "center" }}
                      >
                        <div>
                          <strong>{slot.subject}</strong>
                          <div className="muted" style={{ fontSize: "0.82rem" }}>
                            {slot.day} · {slot.timeSlot}
                            {slot.teacherName ? ` · ${slot.teacherName}` : ""}
                          </div>
                        </div>
                        <div className="row" style={{ gap: "6px", alignItems: "center" }}>
                          {slot.room ? (
                            <span className="badge badge--pending">{slot.room}</span>
                          ) : null}
                          {canModify && (
                            <button
                              type="button"
                              className="btn btn--secondary"
                              style={{
                                minHeight: "28px",
                                padding: "0.2rem 0.55rem",
                                fontSize: "0.76rem",
                              }}
                              onClick={() => {
                                setEditingSlotIndex(i);
                                setManualSlotDay(slot.day);
                                setManualSlotTime(slot.timeSlot);
                                setManualSlotSubject(slot.subject);
                                setManualSlotTeacher(slot.teacherName ?? "");
                                setManualSlotRoom(slot.room ?? "");
                                setShowManualSlotForm(true);
                              }}
                            >
                              Edit
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === "events" ? (
            <div className="stack">
              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <h2 className="card__title" style={{ margin: 0 }}>
                  Class Events — {selectedClass.name}
                </h2>
                <div className="row" style={{ gap: "8px" }}>
                  {(selectedClass.isTeacherInClass ||
                    selectedClass.isCrInClass ||
                    user.role === "admin") && (
                    <button
                      type="button"
                      className="btn sc-btn-primary"
                      onClick={() => setShowClassEventForm((v) => !v)}
                    >
                      {showClassEventForm ? "Cancel" : "+ Create Event"}
                    </button>
                  )}
                </div>
              </div>
              {showClassEventForm &&
                (selectedClass.isTeacherInClass ||
                  selectedClass.isCrInClass ||
                  user.role === "admin") && (
                  <form
                    className="list-item stack"
                    style={{ gap: "10px", padding: "14px" }}
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!classEventTitle.trim() || !classEventDate) {
                        setError("Please provide an event title and date.");
                        return;
                      }
                      setError(null);
                      setNotice(null);
                      setCreatingClassEvent(true);
                      const startsAt = new Date(
                        `${classEventDate}T${classEventTime || "09:30"}:00`,
                      ).toISOString();
                      const res = await createEvent({
                        title: classEventTitle.trim(),
                        type: classEventType,
                        ...(classEventDesc.trim() ? { description: classEventDesc.trim() } : {}),
                        ...(classEventLocation.trim()
                          ? { location: classEventLocation.trim() }
                          : {}),
                        ...(selectedClass.branchId ? { branchId: selectedClass.branchId } : {}),
                        ...(selectedClass.semesterId
                          ? { semesterId: selectedClass.semesterId }
                          : {}),
                        classId: selectedClass.id,
                        startsAt,
                      });
                      setCreatingClassEvent(false);
                      if (!res.ok) {
                        setError(res.error.message);
                        return;
                      }
                      setClassEventTitle("");
                      setClassEventDate("");
                      setClassEventLocation("");
                      setClassEventDesc("");
                      setShowClassEventForm(false);
                      setNotice(
                        `Created event "${res.data.event.title}" for ${selectedClass.name}.`,
                      );
                      await loadPanelResources(selectedClass, "events");
                    }}
                  >
                    <strong style={{ fontSize: "0.95rem" }}>
                      New Event for {selectedClass.name}
                    </strong>
                    <div className="grid-2">
                      <label className="sc-field">
                        <span className="sc-field__label">Event Title</span>
                        <input
                          type="text"
                          className="input sc-input"
                          placeholder="e.g. Lab Assessment 2"
                          value={classEventTitle}
                          onChange={(e) => setClassEventTitle(e.target.value)}
                          required
                        />
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Event Type</span>
                        <select
                          className="select sc-input"
                          value={classEventType}
                          onChange={(e) => setClassEventType(e.target.value as EventTypeDto)}
                        >
                          <option value="academic">Academic</option>
                          <option value="exam">Exam</option>
                          <option value="hackathon">Hackathon</option>
                          <option value="assignment">Assignment</option>
                          <option value="holiday">Holiday</option>
                          <option value="announcement">Announcement</option>
                        </select>
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Date</span>
                        <input
                          type="date"
                          className="input sc-input"
                          value={classEventDate}
                          onChange={(e) => setClassEventDate(e.target.value)}
                          required
                        />
                      </label>
                      <label className="sc-field">
                        <span className="sc-field__label">Start Time</span>
                        <input
                          type="time"
                          className="input sc-input"
                          value={classEventTime}
                          onChange={(e) => setClassEventTime(e.target.value)}
                          required
                        />
                      </label>
                    </div>
                    <label className="sc-field">
                      <span className="sc-field__label">Location (optional)</span>
                      <input
                        type="text"
                        className="input sc-input"
                        placeholder="e.g. Room 204 / Seminar Hall"
                        value={classEventLocation}
                        onChange={(e) => setClassEventLocation(e.target.value)}
                      />
                    </label>
                    <label className="sc-field">
                      <span className="sc-field__label">Description (optional)</span>
                      <textarea
                        rows={2}
                        className="input sc-input"
                        placeholder="Details for students in this class..."
                        value={classEventDesc}
                        onChange={(e) => setClassEventDesc(e.target.value)}
                      />
                    </label>
                    <div className="row" style={{ justifyContent: "flex-end", gap: "8px" }}>
                      <button
                        type="submit"
                        className="btn sc-btn-primary"
                        disabled={creatingClassEvent}
                      >
                        {creatingClassEvent ? "Publishing…" : "Publish Class Event"}
                      </button>
                    </div>
                  </form>
                )}
              {classEvents.length === 0 ? (
                <p className="muted">No upcoming events scheduled for this class.</p>
              ) : (
                <div className="stack" style={{ gap: "8px" }}>
                  {classEvents.map((ev) => (
                    <div key={ev.id} className="list-item">
                      <div className="row" style={{ justifyContent: "space-between" }}>
                        <strong>{ev.title}</strong>
                        <span className="badge badge--ok">{ev.type}</span>
                      </div>
                      <div className="muted" style={{ fontSize: "0.82rem" }}>
                        {new Date(ev.startsAt).toLocaleString()}
                        {ev.location ? ` · ${ev.location}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <AssignmentsWorkspace initialClassId={selectedClass.id} />
          )}
        </section>
      </div>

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
          catalog={catalog}
          onClose={() => setShowSettingsModal(false)}
          onUpdated={async () => {
            await refreshAll(selectedClass.id);
          }}
          onDeleted={async () => {
            setShowSettingsModal(false);
            setNotice(`Deleted "${selectedClass.name}".`);
            backToList();
            await refreshAll(null);
          }}
        />
      )}

      {pendingTimetableConfirm && (
        <ScheduleConfirmModal
          title="Apply this schedule?"
          summary={`Extracted ${pendingTimetableConfirm.items.length} periods from "${pendingTimetableConfirm.sourceName ?? "uploaded file"}". Confirm to apply it to ${selectedClass.name}.`}
          aiPowered={pendingTimetableConfirm.aiPowered}
          items={pendingTimetableConfirm.items}
          busy={applyingTimetable}
          onCancel={() => setPendingTimetableConfirm(null)}
          onConfirm={() => void handleConfirmTimetableUpload()}
        />
      )}
    </div>
  );
}

export default function ClassesPage() {
  return (
    <Suspense fallback={<LoadingScreen message="Loading classes workspace..." />}>
      <ClassesWorkspaceContent />
    </Suspense>
  );
}
