"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type {
  AssignmentDto,
  AuthenticatedUser,
  ClassMessageDto,
  ClassRoomDto,
  EventDto,
  LibraryResourceDto,
} from "@smartcampus/contracts";
import { ArrowRight, GraduationCap } from "lucide-react";
import {
  ClassroomEnvironment,
  type ClassroomJumpTarget,
} from "../../components/classes/ClassroomEnvironment";
import { ExploreMindMap } from "../../components/explore/ExploreMindMap";
import { fetchCurrentUser } from "../../lib/api";

const SAMPLE_CLASSROOM: ClassRoomDto = {
  id: "explore-room-cse-3",
  name: "CSE · Sem 3 (LH-305)",
  originalName: "CSE Sem 3",
  description: "Interactive digital classroom simulation",
  logoUrl: null,
  collegeId: "sample-col",
  collegeName: "SmartCampus Institute of Technology",
  branchId: "sample-br",
  branchName: "Computer Science & Engineering",
  semesterId: "sample-sem",
  semesterLabel: "Sem 3",
  studentInviteCode: "CSE3DEMO",
  teacherInviteCode: null,
  permissions: {
    whoCanSendMessages: "everyone",
    whoCanEditInfo: "teachers_only",
    whoCanPostResources: "teachers_cr",
  },
  classTeacher: {
    id: "prof-rao",
    displayName: "Prof. Shantarani S B",
    email: "faculty@campusbook.edu",
    publicCode: "FAC-305",
    isOwner: true,
  },
  teachers: [
    {
      id: "prof-rao",
      displayName: "Prof. Shantarani S B",
      email: "faculty@campusbook.edu",
      publicCode: "FAC-305",
      isOwner: true,
    },
    {
      id: "prof-sindhu",
      displayName: "Prof. Sindhu K",
      email: "sindhu@campusbook.edu",
      publicCode: "FAC-301",
      isOwner: false,
    },
  ],
  cr: {
    id: "stu-cr",
    displayName: "Aarav Verma",
    email: "aarav@campusbook.edu",
  },
  memberCount: 64,
  pendingMemberCount: 0,
  pendingMembers: [],
  publicMembers: [],
  classMembers: [
    { id: "stu-cr", name: "Aarav Verma", email: "a@campusbook.edu", isCr: true },
    { id: "stu-2", name: "Diya Menon", email: "d@campusbook.edu", isCr: false },
    { id: "stu-3", name: "Rohan Iyer", email: "r@campusbook.edu", isCr: false },
    { id: "stu-4", name: "Sneha Patel", email: "s@campusbook.edu", isCr: false },
    { id: "stu-5", name: "Kabir Nair", email: "k@campusbook.edu", isCr: false },
    { id: "stu-6", name: "Ananya Reddy", email: "an@campusbook.edu", isCr: false },
    { id: "stu-7", name: "Vikram Joshi", email: "v@campusbook.edu", isCr: false },
    { id: "stu-8", name: "Meera Kulkarni", email: "m@campusbook.edu", isCr: false },
  ],
  fileCount: 14,
  eventCount: 2,
  myMembershipStatus: "active",
  isTeacherInClass: false,
  isCrInClass: false,
  createdAt: "2026-12-01T00:00:00.000Z",
  timetableEntries: [
    {
      day: "Monday",
      timeSlot: "09:00-10:00",
      subject: "Operating Systems (CS304)",
      room: "LH-305",
      teacherName: "Prof. Sindhu K",
    },
    {
      day: "Monday",
      timeSlot: "10:00-11:00",
      subject: "Data Structures & Algorithms (CS305)",
      room: "LH-305",
      teacherName: "Prof. Shantarani S B",
    },
    {
      day: "Tuesday",
      timeSlot: "09:00-10:00",
      subject: "Object Oriented Java (CS302)",
      room: "LH-305",
      teacherName: "Prof. G Amala",
    },
  ],
  timetableTimings: [],
  classSubjects: ["Operating Systems", "Data Structures", "OOP with Java", "DD&CO", "M3"],
  timetableSourceName: null,
  timetableUpdatedAt: null,
};

const SAMPLE_NOTES: readonly LibraryResourceDto[] = [
  {
    id: "sim-note-1",
    originalName: "Module_2_CPU_Scheduling.pdf",
    generatedName: "Module 2 — CPU Scheduling & Deadlocks",
    mimeType: "application/pdf",
    sizeBytes: 245760,
    sha256: null,
    status: "accepted",
    rejectionReason: null,
    branchId: "sample-br",
    semesterId: "sample-sem",
    subjectId: null,
    classId: SAMPLE_CLASSROOM.id,
    moduleName: "Module 2",
    category: "notes",
    version: 1,
    parentFileId: null,
    createdAt: "2026-12-16T08:00:00.000Z",
    uploadedByName: "Prof. Sindhu K",
    summary: "CPU scheduling algorithms and deadlock avoidance.",
    isBookmarked: false,
    subjectName: "Operating Systems",
    subjectCode: "CS304",
    colorHex: "#14b8a6",
    className: SAMPLE_CLASSROOM.name,
  },
];

const SAMPLE_EVENTS: readonly EventDto[] = [
  {
    id: "sim-ev-1",
    title: "DSA Binary Heap Coding Lab",
    description: "Hands-on lab evaluation in LH-305 / Lab 2",
    type: "academic",
    status: "published",
    branchId: "sample-br",
    semesterId: "sample-sem",
    subjectId: null,
    sectionId: null,
    classId: SAMPLE_CLASSROOM.id,
    location: "CS Lab 2",
    organizer: "Prof. Shantarani S B",
    isPostponed: false,
    startsAt: "2026-12-28T10:00:00.000Z",
    endsAt: null,
    expiresAt: null,
    isExpired: false,
    createdById: "prof-rao",
    approvedById: null,
    approvedAt: null,
    subject: null,
  },
];

const SAMPLE_ASSIGNMENTS: readonly AssignmentDto[] = [
  {
    id: "sim-asg-1",
    title: "Implement Min-Heap Priority Queue",
    description: "Build insert, extractMin, and heapify with complexity notes.",
    classId: SAMPLE_CLASSROOM.id,
    className: SAMPLE_CLASSROOM.name,
    branchId: "sample-br",
    semesterId: "sample-sem",
    sectionId: null,
    subjectId: null,
    subjectLabel: "Data Structures",
    subjectName: "Data Structures",
    subjectCode: "CS305",
    dueAt: "2026-12-29T17:00:00.000Z",
    maxMarks: 100,
    status: "active",
    createdById: "prof-rao",
    createdByName: "Prof. Shantarani S B",
    createdByRole: "teacher",
    submissionCount: 42,
    totalStudents: 64,
    mySubmission: null,
    createdAt: "2026-12-15T09:00:00.000Z",
    updatedAt: "2026-12-15T09:00:00.000Z",
  },
];

const SAMPLE_MESSAGES: readonly ClassMessageDto[] = [
  {
    id: "sim-msg-1",
    classId: SAMPLE_CLASSROOM.id,
    senderId: "stu-cr",
    senderName: "Aarav Verma",
    senderRole: "cr",
    senderPhotoUrl: null,
    body: "Prof uploaded today's Operating Systems notes on the board!",
    attachmentUrl: null,
    attachmentName: null,
    attachmentType: null,
    linkedResourceId: null,
    createdAt: "2026-12-18T03:35:00.000Z",
  },
];

export default function ExplorePage() {
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [clockMode, setClockMode] = useState<"in_session" | "up_next">("in_session");
  const [simNotice, setSimNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchCurrentUser().then((res) => {
      if (!active) return;
      setUser(res.ok ? res.data.user : null);
    });
    return () => {
      active = false;
    };
  }, []);

  // Deterministic sample clock aligned to Monday 09:20 (In Session) or 08:35 (Up Next)
  const simulatedClock = useMemo(
    () =>
      clockMode === "in_session"
        ? new Date(2026, 11, 14, 9, 20, 0)
        : new Date(2026, 11, 14, 8, 35, 0),
    [clockMode],
  );

  function handleSimJump(tab: ClassroomJumpTarget) {
    const labelMap: Record<ClassroomJumpTarget, string> = {
      room: "Classroom Smartboard",
      notes: "Notes Mind Map Shelf (sign in to open class files)",
      schedule: "Class Weekly Schedule & Auto Arrange",
      events: "Classroom Noticeboard & Events",
      assignments: "Give & Submit Assignments Desk",
      chat: "Live Class Discussion Chat",
    };
    setSimNotice(`Classroom simulation: switched station to "${labelMap[tab]}".`);
  }

  return (
    <div className="stack" style={{ gap: "18px" }}>
      {/* Hero Banner */}
      <section className="card sc-hero-card sc-enter" style={{ padding: "22px" }}>
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            gap: "16px",
            flexWrap: "wrap",
          }}
        >
          <div className="sc-auth-brand">
            <img
              src="/images/logo-mark.png"
              alt="Campus Book logo"
              width={48}
              height={48}
              style={{ objectFit: "cover", borderRadius: "12px", flexShrink: 0 }}
            />
            <div>
              <span className="badge badge--ok" style={{ marginBottom: "6px" }}>
                Campus Book Tour
              </span>
              <h1 className="page-title" style={{ margin: 0, fontSize: "1.45rem" }}>
                Campus Book — Live Classrooms, Smart Schedules &amp; AI
              </h1>
              <div className="muted" style={{ fontSize: "0.86rem", marginTop: "4px" }}>
                See every workflow mapped out with interactive light paths, and step inside a live
                simulated classroom before signing in.
              </div>
            </div>
          </div>

          <div className="row" style={{ gap: "10px", flexWrap: "wrap" }}>
            {user ? (
              <Link href="/" className="btn sc-btn-primary">
                Open My Dashboard
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link href="/signin" className="btn sc-btn-primary">
                  Sign In / Get Started
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link href="/signin?mode=register" className="btn btn--secondary">
                  Create Account
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Interactive Mind Map with "What if user presses this button?" Glowing Light Paths */}
      <ExploreMindMap signedIn={Boolean(user)} />

      {/* Imagine a Real Class — Interactive Class Environment Preview */}
      <section className="card stack" style={{ gap: "14px", padding: "20px" }}>
        <div
          className="row"
          style={{
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "10px",
          }}
        >
          <div className="stack" style={{ gap: "4px" }}>
            <div className="row" style={{ alignItems: "center", gap: "8px" }}>
              <GraduationCap className="h-5 w-5 text-teal-400" aria-hidden="true" />
              <h2 className="card__title" style={{ margin: 0, fontSize: "1.18rem" }}>
                Imagine a Real Class — Classroom Environment
              </h2>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: "0.85rem" }}>
              Step inside a live digital college classroom with Teacher Podium, CR Desk, Student
              Seating Desks, and real-time lecture board.
            </p>
          </div>

          <div className="row" style={{ gap: "8px" }}>
            <button
              type="button"
              className={`btn ${clockMode === "in_session" ? "sc-btn-primary" : "btn--secondary"} !min-h-8 !px-3 text-xs`}
              onClick={() => setClockMode("in_session")}
            >
              ● Lecture Active (09:20)
            </button>
            <button
              type="button"
              className={`btn ${clockMode === "up_next" ? "sc-btn-primary" : "btn--secondary"} !min-h-8 !px-3 text-xs`}
              onClick={() => setClockMode("up_next")}
            >
              Before Bell (08:35)
            </button>
          </div>
        </div>

        {simNotice && <div className="alert alert--ok">{simNotice}</div>}

        <ClassroomEnvironment
          selectedClass={SAMPLE_CLASSROOM}
          currentUserId="stu-2"
          currentUserRole="student"
          notes={SAMPLE_NOTES}
          events={SAMPLE_EVENTS}
          assignments={SAMPLE_ASSIGNMENTS}
          messages={SAMPLE_MESSAGES}
          clockOverride={simulatedClock}
          isSimulation
          onNavigateTab={handleSimJump}
          onOpenAiAssistant={() =>
            setSimNotice(
              "Sign in to chat with SmartCampus AI directly inside this classroom (role permissions enforced automatically).",
            )
          }
        />
      </section>
    </div>
  );
}
