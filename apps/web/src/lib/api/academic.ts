import type {
  AiAssistantChatRequest,
  AiAssistantChatResponse,
  ApiResult,
  AssignmentDto,
  AssignmentSubmissionDto,
  ClassNotesCapabilitiesPayload,
  CreateAssignmentRequest,
  CurrentAndNextClassPayload,
  EventDto,
  EventTypeDto,
  FileIngestionOutcomePayload,
  FileRecordDto,
  FileReviewDecisionRequest,
  GradeSubmissionRequest,
  LibraryResourceDto,
  MatchedClassTimetableDto,
  NotificationDto,
  NotificationPreferenceDto,
  PendingStudentVerificationItem,
  PendingTeacherApprovalItem,
  RelevantResourcesPayload,
  SignedFileUrlPayload,
  SubmitAssignmentRequest,
  TimetableCellDto,
  TimetableVersionDto,
  UpdateResourceMetadataRequest,
} from "@smartcampus/contracts";
import { apiBaseUrl, apiRequest, streamProgressRequest, type ProgressStageEvent } from "./client";

export function fetchPendingStudentVerifications(): Promise<
  ApiResult<{ items: PendingStudentVerificationItem[] }>
> {
  return apiRequest<{ items: PendingStudentVerificationItem[] }>("/approvals/students");
}

export interface StudentVerificationDirectoryItem {
  readonly enrollmentId: string | null;
  readonly studentId: string;
  readonly studentName: string;
  readonly studentEmail: string;
  readonly studentPhotoUrl: string | null;
  readonly rollNumber: string | null;
  readonly branchId: string | null;
  readonly branchName: string | null;
  readonly semesterName: string | null;
  readonly sectionName: string | null;
  readonly verificationStatus: "pending" | "rejected" | "verified" | "unverified";
  readonly emailVerified: boolean;
  readonly enrolledAt: string;
}

export function fetchStudentVerificationDirectory(): Promise<
  ApiResult<{ items: StudentVerificationDirectoryItem[] }>
> {
  return apiRequest<{ items: StudentVerificationDirectoryItem[] }>("/approvals/students/directory");
}

export function verifyStudentAccount(studentId: string): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/approvals/students/users/${studentId}/verify`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function verifyStudentEnrollment(enrollmentId: string): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/approvals/students/${enrollmentId}/verify`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function rejectStudentEnrollment(
  enrollmentId: string,
  reason?: string,
): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/approvals/students/${enrollmentId}/reject`, {
    method: "POST",
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export function fetchPendingTeacherApprovals(): Promise<
  ApiResult<{ items: PendingTeacherApprovalItem[] }>
> {
  return apiRequest<{ items: PendingTeacherApprovalItem[] }>("/approvals/teachers");
}

export function approveTeacherRequest(approvalId: string): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/approvals/teachers/${approvalId}/approve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function rejectTeacherRequest(
  approvalId: string,
  reason?: string,
): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/approvals/teachers/${approvalId}/reject`, {
    method: "POST",
    body: JSON.stringify(reason ? { reason } : {}),
  });
}

export interface StudentArrangedSlotDto {
  readonly day: string;
  readonly timeSlot: string;
  readonly classId: string | null;
  readonly classLabel: string;
  readonly subject: string;
  readonly room: string | null;
  readonly kind: "lecture" | "lab" | "tutorial" | "elective" | "activity" | "study";
  readonly batch: string | null;
  readonly generated: boolean;
}

export interface StudentBatchPromptDto {
  readonly classId: string;
  readonly className: string;
  readonly options: readonly string[];
}

export interface StudentAutoArrangePayload {
  readonly arranged: boolean;
  readonly needsInput: readonly StudentBatchPromptDto[];
  readonly entries: StudentArrangedSlotDto[];
  readonly hardConflicts: string[];
  readonly diff: { readonly added: number; readonly removed: number; readonly kept: number };
  readonly planHash: string;
  readonly baseVersion: number;
  readonly includeStudyBlocks: boolean;
  readonly matchedClasses: string[];
  readonly summary: string;
}

export function autoArrangeStudentTimetable(
  body: {
    readonly includeStudyBlocks?: boolean;
    readonly classPrefs?: ReadonlyArray<{
      readonly classId: string;
      readonly batch: string | null;
      readonly electiveIds?: readonly string[];
    }>;
    readonly currentEntries?: ReadonlyArray<{
      readonly day: string;
      readonly timeSlot: string;
      readonly classLabel?: string;
      readonly subject: string;
      readonly kind?: string;
    }>;
  },
  options?: { readonly onStage?: (event: ProgressStageEvent) => void },
): Promise<ApiResult<StudentAutoArrangePayload>> {
  return streamProgressRequest<StudentAutoArrangePayload>(
    "/timetable/student/auto-arrange",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      fallbackErrorMessage: "Unable to auto-arrange student schedule.",
    },
    options?.onStage,
  );
}

export function commitStudentTimetable(body: {
  readonly planHash: string;
  readonly baseVersion: number;
  readonly includeStudyBlocks?: boolean;
  readonly entries: readonly StudentArrangedSlotDto[];
}): Promise<ApiResult<{ savedCount: number; version: number; planHash: string }>> {
  return apiRequest<{ savedCount: number; version: number; planHash: string }>(
    "/timetable/student/commit",
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function fetchTimetable(): Promise<
  ApiResult<{
    entries: TimetableCellDto[];
    matchedClasses?: MatchedClassTimetableDto[];
    studentSchedulePlan?: StudentArrangedSlotDto[];
    studentScheduleVersion?: number;
    studentScheduleHash?: string | null;
    studentIncludeStudyBlocks?: boolean;
  }>
> {
  return apiRequest<{
    entries: TimetableCellDto[];
    matchedClasses?: MatchedClassTimetableDto[];
    studentSchedulePlan?: StudentArrangedSlotDto[];
    studentScheduleVersion?: number;
    studentScheduleHash?: string | null;
    studentIncludeStudyBlocks?: boolean;
  }>("/timetable");
}

export function fetchCurrentAndNextClass(): Promise<ApiResult<CurrentAndNextClassPayload>> {
  return apiRequest<CurrentAndNextClassPayload>("/timetable/now");
}

export function createTimetableEntry(input: {
  readonly sectionId: string;
  readonly subjectId: string;
  readonly dayOfWeek: number;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly teacherId?: string;
}): Promise<ApiResult<{ entry: TimetableCellDto }>> {
  return apiRequest<{ entry: TimetableCellDto }>("/timetable", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchAcademicSubjects(): Promise<
  ApiResult<{
    subjects: Array<{
      id: string;
      name: string;
      code: string;
      branchId: string;
      semesterId: string | null;
    }>;
  }>
> {
  return apiRequest("/academic/subjects");
}

export function fetchRelevantResources(): Promise<ApiResult<RelevantResourcesPayload>> {
  return apiRequest<RelevantResourcesPayload>("/library/relevant");
}

export function fetchLibraryResources(
  params: {
    q?: string;
    classId?: string;
    cursor?: string;
    limit?: number;
    branchId?: string;
    semesterId?: string;
    subjectId?: string;
    bookmarked?: boolean;
  } = {},
): Promise<ApiResult<{ resources: LibraryResourceDto[]; nextCursor?: string | null }>> {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.classId) sp.set("classId", params.classId);
  if (params.cursor) sp.set("cursor", params.cursor);
  if (params.limit) sp.set("limit", String(params.limit));
  if (params.branchId) sp.set("branchId", params.branchId);
  if (params.semesterId) sp.set("semesterId", params.semesterId);
  if (params.subjectId) sp.set("subjectId", params.subjectId);
  if (params.bookmarked) sp.set("bookmarked", "true");
  const qs = sp.toString();
  return apiRequest<{ resources: LibraryResourceDto[]; nextCursor?: string | null }>(
    `/library/resources${qs ? `?${qs}` : ""}`,
  );
}

export function fetchClassNotesCapabilities(
  classId: string,
): Promise<ApiResult<ClassNotesCapabilitiesPayload>> {
  return apiRequest<ClassNotesCapabilitiesPayload>(
    `/classes/${encodeURIComponent(classId)}/capabilities`,
  );
}

export function fetchSignedFileUrl(
  fileId: string,
  mode: "inline" | "attachment" = "inline",
): Promise<ApiResult<SignedFileUrlPayload>> {
  return apiRequest<SignedFileUrlPayload>(
    `/files/${encodeURIComponent(fileId)}/signed-url?mode=${mode}`,
  );
}

export async function uploadAcademicFile(
  file: File,
  branchId?: string,
  extra?: {
    readonly classId?: string;
    readonly moduleName?: string;
    readonly generatedName?: string;
    readonly category?: string;
  },
): Promise<ApiResult<FileIngestionOutcomePayload>> {
  try {
    const form = new FormData();
    form.append("file", file);
    if (branchId) form.append("branchId", branchId);
    if (extra?.classId) form.append("classId", extra.classId);
    if (extra?.moduleName) form.append("moduleName", extra.moduleName);
    if (extra?.generatedName) form.append("generatedName", extra.generatedName);
    if (extra?.category) form.append("category", extra.category);
    const response = await fetch(`${apiBaseUrl()}/files/upload`, {
      method: "POST",
      credentials: "include",
      body: form,
    });
    return (await response.json()) as ApiResult<FileIngestionOutcomePayload>;
  } catch {
    return {
      ok: false,
      error: { code: "INTERNAL_ERROR", message: "Unable to upload file to the SmartCampus API" },
    };
  }
}

export function toggleBookmarkResource(
  fileId: string,
  bookmark: boolean,
): Promise<ApiResult<{ bookmarked: boolean; fileId: string }>> {
  return apiRequest<{ bookmarked: boolean; fileId: string }>(
    `/library/resources/${fileId}/bookmark`,
    {
      method: bookmark ? "POST" : "DELETE",
      body: bookmark ? JSON.stringify({}) : undefined,
    },
  );
}

export function updateResourceMetadata(
  fileId: string,
  body: UpdateResourceMetadataRequest,
): Promise<ApiResult<{ resource: LibraryResourceDto }>> {
  return apiRequest<{ resource: LibraryResourceDto }>(`/library/resources/${fileId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function fetchFileReviewQueue(): Promise<ApiResult<{ files: FileRecordDto[] }>> {
  return apiRequest<{ files: FileRecordDto[] }>("/files/review-queue");
}

export function decideReviewFile(
  fileId: string,
  body: FileReviewDecisionRequest,
): Promise<ApiResult<{ file: FileRecordDto }>> {
  return apiRequest<{ file: FileRecordDto }>(`/files/${fileId}/decide`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function authenticatedFileContentUrl(fileId: string): string {
  return `${apiBaseUrl()}/files/${fileId}/content`;
}

export function fetchEvents(params?: {
  type?: EventTypeDto;
  branchId?: string;
  semesterId?: string;
  limit?: number;
  includeUnpublished?: boolean;
}): Promise<ApiResult<{ events: EventDto[] }>> {
  const sp = new URLSearchParams();
  if (params?.type) sp.set("type", params.type);
  if (params?.branchId) sp.set("branchId", params.branchId);
  if (params?.semesterId) sp.set("semesterId", params.semesterId);
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.includeUnpublished) sp.set("includeUnpublished", "true");
  const qs = sp.toString();
  return apiRequest<{ events: EventDto[] }>(`/events${qs ? `?${qs}` : ""}`);
}

export function fetchCalendarEvents(params?: {
  from?: string;
  to?: string;
  type?: EventTypeDto;
}): Promise<ApiResult<{ events: EventDto[]; byDate: Record<string, EventDto[]> }>> {
  const sp = new URLSearchParams();
  if (params?.from) sp.set("from", params.from);
  if (params?.to) sp.set("to", params.to);
  if (params?.type) sp.set("type", params.type);
  const qs = sp.toString();
  return apiRequest<{ events: EventDto[]; byDate: Record<string, EventDto[]> }>(
    `/events/calendar${qs ? `?${qs}` : ""}`,
  );
}

export function fetchEventHistory(): Promise<ApiResult<{ events: EventDto[] }>> {
  return apiRequest<{ events: EventDto[] }>("/events/history");
}

export function createEvent(body: {
  title: string;
  description?: string;
  type: EventTypeDto;
  status?: "draft" | "pending_approval" | "published";
  branchId?: string;
  semesterId?: string;
  subjectId?: string;
  sectionId?: string;
  classId?: string;
  location?: string;
  organizer?: string;
  startsAt: string;
  endsAt?: string;
  expiresAt?: string;
}): Promise<ApiResult<{ event: EventDto }>> {
  return apiRequest<{ event: EventDto }>("/events", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateEvent(
  id: string,
  body: {
    title?: string;
    isPostponed?: boolean;
    startsAt?: string;
    endsAt?: string | null;
    status?: "draft" | "pending_approval" | "published" | "expired" | "cancelled";
  },
): Promise<ApiResult<{ event: EventDto }>> {
  return apiRequest<{ event: EventDto }>(`/events/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function approveEvent(id: string): Promise<ApiResult<{ event: EventDto }>> {
  return apiRequest<{ event: EventDto }>(`/events/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function deleteEvent(id: string): Promise<ApiResult<{ deleted: boolean; id: string }>> {
  return apiRequest<{ deleted: boolean; id: string }>(`/events/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function deleteLibraryResource(
  id: string,
): Promise<ApiResult<{ deleted: boolean; id: string }>> {
  return apiRequest<{ deleted: boolean; id: string }>(
    `/library/resources/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function fetchAssignments(): Promise<ApiResult<{ assignments: AssignmentDto[] }>> {
  return apiRequest<{ assignments: AssignmentDto[] }>("/assignments");
}

export function createAssignment(
  body: CreateAssignmentRequest,
): Promise<ApiResult<{ assignment: AssignmentDto }>> {
  return apiRequest<{ assignment: AssignmentDto }>("/assignments", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function deleteAssignment(id: string): Promise<ApiResult<{ deleted: boolean; id: string }>> {
  return apiRequest<{ deleted: boolean; id: string }>(`/assignments/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function submitAssignment(
  id: string,
  body: SubmitAssignmentRequest,
): Promise<ApiResult<{ submission: AssignmentSubmissionDto }>> {
  return apiRequest<{ submission: AssignmentSubmissionDto }>(
    `/assignments/${encodeURIComponent(id)}/submit`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function fetchAssignmentSubmissions(
  id: string,
): Promise<ApiResult<{ submissions: AssignmentSubmissionDto[] }>> {
  return apiRequest<{ submissions: AssignmentSubmissionDto[] }>(
    `/assignments/${encodeURIComponent(id)}/submissions`,
  );
}

export function gradeAssignmentSubmission(
  assignmentId: string,
  submissionId: string,
  body: GradeSubmissionRequest,
): Promise<ApiResult<{ submission: AssignmentSubmissionDto }>> {
  return apiRequest<{ submission: AssignmentSubmissionDto }>(
    `/assignments/${encodeURIComponent(assignmentId)}/submissions/${encodeURIComponent(submissionId)}/grade`,
    {
      method: "POST",
      body: JSON.stringify(body),
    },
  );
}

export function fetchNotifications(
  unreadOnly = false,
  limit = 50,
): Promise<ApiResult<{ notifications: NotificationDto[]; unreadCount: number }>> {
  const sp = new URLSearchParams();
  if (unreadOnly) sp.set("unreadOnly", "true");
  sp.set("limit", String(limit));
  return apiRequest<{ notifications: NotificationDto[]; unreadCount: number }>(
    `/notifications?${sp.toString()}`,
  );
}

export function markNotificationRead(
  id: string,
): Promise<ApiResult<{ notification: NotificationDto }>> {
  return apiRequest<{ notification: NotificationDto }>(`/notifications/${id}/read`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function markAllNotificationsRead(): Promise<ApiResult<{ updatedCount: number }>> {
  return apiRequest<{ updatedCount: number }>("/notifications/read-all", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchNotificationPreferences(): Promise<
  ApiResult<{ preferences: NotificationPreferenceDto }>
> {
  return apiRequest<{ preferences: NotificationPreferenceDto }>("/notifications/preferences");
}

export function updateNotificationPreferences(body: {
  eventReminderHours?: number;
  pushEnabled?: boolean;
}): Promise<ApiResult<{ preferences: NotificationPreferenceDto }>> {
  return apiRequest<{ preferences: NotificationPreferenceDto }>("/notifications/preferences", {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function fetchTimetableVersions(
  sectionId: string,
): Promise<ApiResult<{ versions: TimetableVersionDto[] }>> {
  return apiRequest<{ versions: TimetableVersionDto[] }>(
    `/timetable/versions?sectionId=${encodeURIComponent(sectionId)}`,
  );
}

export function createTimetableVersion(body: {
  sectionId: string;
  notes?: string;
  notifyStudents?: boolean;
}): Promise<ApiResult<{ version: TimetableVersionDto }>> {
  return apiRequest<{ version: TimetableVersionDto }>("/timetable/versions", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface TeacherTimetableApplyPayload {
  readonly matched: boolean;
  readonly matchedCount: number;
  readonly totalCount: number;
  readonly matchedClasses: string[];
  readonly unmatchedSlots: string[];
  readonly message: string;
}

export function applyTeacherTimetable(body: {
  readonly entries: ReadonlyArray<{
    readonly day: string;
    readonly timeSlot: string;
    readonly classLabel: string;
    readonly subject: string;
    readonly room?: string;
  }>;
  readonly classTimetables?: ReadonlyArray<{
    readonly classLabel: string;
    readonly entries: ReadonlyArray<{
      readonly day: string;
      readonly timeSlot: string;
      readonly subject: string;
    }>;
  }>;
}): Promise<ApiResult<TeacherTimetableApplyPayload>> {
  return apiRequest<TeacherTimetableApplyPayload>("/timetable/teacher/apply", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export interface TeacherArrangedSlotDto {
  readonly day: string;
  readonly timeSlot: string;
  readonly classId: string | null;
  readonly classLabel: string;
  readonly subject: string;
  readonly room: string | null;
}

export interface TeacherAutoArrangePayload {
  readonly arranged: boolean;
  readonly needsConfiguration?: boolean;
  readonly aiPowered: boolean;
  readonly matchedCount: number;
  readonly matchedClasses: string[];
  readonly conflictedSkipped: string[];
  readonly entries: TeacherArrangedSlotDto[];
  readonly summary: string;
  readonly previewOnly: boolean;
}

export function autoArrangeTeacherTimetable(
  body: {
    readonly previewOnly?: boolean;
    readonly currentEntries?: ReadonlyArray<{
      readonly day: string;
      readonly timeSlot: string;
      readonly classLabel: string;
      readonly subject: string;
      readonly room?: string;
    }>;
  },
  options?: { readonly onStage?: (event: ProgressStageEvent) => void },
): Promise<ApiResult<TeacherAutoArrangePayload>> {
  return streamProgressRequest<TeacherAutoArrangePayload>(
    "/timetable/teacher/auto-arrange",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      fallbackErrorMessage: "Unable to auto-arrange schedules.",
    },
    options?.onStage,
  );
}

export async function extractTeacherTimetableUpload(
  file: File,
  options?: { readonly onStage?: (event: ProgressStageEvent) => void },
): Promise<
  ApiResult<{
    sourceName: string;
    aiPowered: boolean;
    timings?: Array<{
      readonly id: string;
      readonly isBreak?: boolean;
      readonly replacedDefaultId?: string;
    }>;
    entries: Array<{
      readonly day: string;
      readonly timeSlot: string;
      readonly subject: string;
      readonly room: string | null;
      readonly teacherName: string | null;
    }>;
  }>
> {
  const form = new FormData();
  form.append("file", file);
  return streamProgressRequest<{
    sourceName: string;
    aiPowered: boolean;
    timings?: Array<{
      readonly id: string;
      readonly isBreak?: boolean;
      readonly replacedDefaultId?: string;
    }>;
    entries: Array<{
      readonly day: string;
      readonly timeSlot: string;
      readonly subject: string;
      readonly room: string | null;
      readonly teacherName: string | null;
    }>;
  }>(
    "/timetable/teacher/extract-upload",
    {
      method: "POST",
      body: form,
      fallbackErrorMessage: "Unable to extract schedule file.",
    },
    options?.onStage,
  );
}

export async function uploadAssignmentAttachment(
  assignmentId: string,
  file: File,
): Promise<ApiResult<{ assignment: AssignmentDto }>> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${apiBaseUrl()}/assignments/${assignmentId}/attachment`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  return (await res.json()) as ApiResult<{ assignment: AssignmentDto }>;
}

export type GroqTtsVoice = "autumn" | "diana" | "hannah" | "austin" | "daniel" | "troy";

export function sendAiAssistantMessage(
  body: AiAssistantChatRequest,
): Promise<ApiResult<AiAssistantChatResponse>> {
  return apiRequest<AiAssistantChatResponse>("/ai/assistant/chat", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/**
 * Synthesizes smooth human-like speech via Groq Orpheus (zero extra server RAM).
 * Returns `null` when Groq TTS is unavailable so callers fall back to browser speech.
 */
export async function synthesizeAiSpeech(
  text: string,
  options?: { readonly voice?: GroqTtsVoice; readonly signal?: AbortSignal },
): Promise<Blob | null> {
  const cleaned = text.trim().slice(0, 1000);
  if (!cleaned) return null;
  try {
    const res = await fetch(`${apiBaseUrl()}/ai/assistant/tts`, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      ...(options?.signal ? { signal: options.signal } : {}),
      body: JSON.stringify({
        text: cleaned,
        ...(options?.voice ? { voice: options.voice } : {}),
      }),
    });
    if (!res.ok || res.status === 204) return null;
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.startsWith("audio/")) return null;
    const blob = await res.blob();
    return blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}
