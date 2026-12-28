import type {
  ApiResult,
  ClassJoinLogDto,
  ClassMessageDto,
  ClassQrPayload,
  ClassRoomDto,
  CreateClassBody,
  RemoveClassMemberResponse,
  UpdateClassBody,
} from "@smartcampus/contracts";
import { apiRequest, streamProgressRequest, type ProgressStageEvent } from "./client";

export interface ClassTeacherCandidateDto {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly publicCode: string | null;
}

export interface ClassesListPayload {
  readonly classes: ClassRoomDto[];
  readonly teachers: ClassTeacherCandidateDto[];
  readonly summary: {
    readonly classCount: number;
    readonly totalStudents: number;
    readonly totalFiles: number;
    readonly totalEvents: number;
  } | null;
}

export interface ClassInvitePreviewDto {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly logoUrl: string | null;
  readonly collegeName: string;
  readonly branchName: string | null;
  readonly classTeacherName: string | null;
  readonly inviteKind: "student" | "teacher";
  readonly invitedBy?: {
    readonly id: string;
    readonly name: string;
    readonly role: "cr" | "teacher";
  } | null;
  readonly memberCount: number;
  readonly inviteCode: string;
}

export function fetchClasses(): Promise<ApiResult<ClassesListPayload>> {
  return apiRequest<ClassesListPayload>("/classes");
}

export function createClassRoom(
  body: CreateClassBody,
): Promise<
  ApiResult<{ id: string; name: string; studentInviteCode: string; teacherInviteCode: string }>
> {
  return apiRequest<{
    id: string;
    name: string;
    studentInviteCode: string;
    teacherInviteCode: string;
  }>("/classes", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateClassRoom(
  classId: string,
  body: UpdateClassBody,
): Promise<ApiResult<{ id: string; name: string }>> {
  return apiRequest<{ id: string; name: string }>(`/classes/${classId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteClassRoom(classId: string): Promise<ApiResult<{ deletedClassId: string }>> {
  return apiRequest<{ deletedClassId: string }>(`/classes/${classId}`, {
    method: "DELETE",
  });
}

export function fetchClassQr(classId: string): Promise<ApiResult<ClassQrPayload>> {
  return apiRequest<ClassQrPayload>(`/classes/${classId}/qr`);
}

export function fetchClassInvite(
  inviteCode: string,
  ref?: string | null,
): Promise<ApiResult<ClassInvitePreviewDto>> {
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  return apiRequest<ClassInvitePreviewDto>(`/classes/join/${encodeURIComponent(inviteCode)}${qs}`);
}

export function joinClassByCode(
  code: string,
  referrerUserId?: string | null,
): Promise<
  ApiResult<{ joinedAs: "student" | "teacher"; classId: string; className: string; status: string }>
> {
  return apiRequest<{
    joinedAs: "student" | "teacher";
    classId: string;
    className: string;
    status: string;
  }>("/classes/join", {
    method: "POST",
    body: JSON.stringify({
      code,
      ...(referrerUserId ? { referrerUserId } : {}),
    }),
  });
}

export function joinClassByInvite(
  inviteCode: string,
  referrerUserId?: string | null,
): Promise<
  ApiResult<{ joinedAs: "student" | "teacher"; classId: string; className: string; status: string }>
> {
  const qs = referrerUserId ? `?ref=${encodeURIComponent(referrerUserId)}` : "";
  return apiRequest<{
    joinedAs: "student" | "teacher";
    classId: string;
    className: string;
    status: string;
  }>(`/classes/join/${encodeURIComponent(inviteCode)}${qs}`, {
    method: "POST",
    body: JSON.stringify(referrerUserId ? { referrerUserId } : {}),
  });
}

export function decideClassMember(
  classId: string,
  memberId: string,
  decision: "accept" | "reject",
): Promise<ApiResult<{ decided: boolean }>> {
  return apiRequest<{ decided: boolean }>(`/classes/${classId}/members/${memberId}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}

export function removeClassMember(
  classId: string,
  userId: string,
): Promise<ApiResult<RemoveClassMemberResponse>> {
  return apiRequest<RemoveClassMemberResponse>(`/classes/${classId}/members/${userId}`, {
    method: "DELETE",
  });
}

export function leaveClassMembership(
  classId: string,
  options?: { transferToUserId?: string },
): Promise<ApiResult<{ leftClassId: string; transferredToUserId?: string | null }>> {
  return apiRequest<{ leftClassId: string; transferredToUserId?: string | null }>(
    `/classes/${classId}/leave`,
    {
      method: "POST",
      body: JSON.stringify(
        options?.transferToUserId ? { transferToUserId: options.transferToUserId } : {},
      ),
    },
  );
}

export function promoteClassAdmin(
  classId: string,
  userId: string,
): Promise<ApiResult<{ classId: string; adminUserId: string }>> {
  return apiRequest<{ classId: string; adminUserId: string }>(`/classes/${classId}/admins`, {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
}

export function assignClassCr(
  classId: string,
  crId: string | null,
): Promise<ApiResult<{ classId: string; crId: string | null }>> {
  return apiRequest<{ classId: string; crId: string | null }>(`/classes/${classId}/assign-cr`, {
    method: "POST",
    body: JSON.stringify({ crId }),
  });
}

export function fetchClassJoinLogs(
  classId: string,
): Promise<ApiResult<{ joinLogs: ClassJoinLogDto[] }>> {
  return apiRequest<{ joinLogs: ClassJoinLogDto[] }>(`/classes/${classId}/join-logs`);
}

export interface ClassTimetableUploadResponse {
  readonly classId: string;
  readonly sourceName: string | null;
  readonly updatedAt: string;
  readonly aiPowered?: boolean;
  readonly previewOnly?: boolean;
  readonly timings?: Array<{
    readonly id: string;
    readonly isBreak?: boolean;
    readonly replacedDefaultId?: string;
  }>;
  readonly entries: Array<{
    readonly day: string;
    readonly timeSlot: string;
    readonly subject: string;
    readonly room?: string | null;
    readonly teacherName?: string | null;
  }>;
}

export async function uploadClassTimetableFile(
  classId: string,
  file: File,
  options?: {
    readonly previewOnly?: boolean;
    readonly onStage?: (event: ProgressStageEvent) => void;
  },
): Promise<ApiResult<ClassTimetableUploadResponse>> {
  const form = new FormData();
  form.append("file", file);
  if (options?.previewOnly) {
    form.append("previewOnly", "true");
  }
  const qs = options?.previewOnly ? "?preview=true" : "";
  return streamProgressRequest<ClassTimetableUploadResponse>(
    `/classes/${classId}/timetable-upload${qs}`,
    {
      method: "POST",
      body: form,
      fallbackErrorMessage: "Unable to upload schedule file.",
    },
    options?.onStage,
  );
}

export function saveClassTimetableEntries(
  classId: string,
  body: {
    readonly sourceName?: string | null;
    readonly timings?: ReadonlyArray<{
      readonly id: string;
      readonly isBreak?: boolean;
      readonly replacedDefaultId?: string;
    }>;
    readonly entries: ReadonlyArray<{
      readonly day: string;
      readonly timeSlot: string;
      readonly subject: string;
      readonly room?: string | null;
      readonly teacherName?: string | null;
    }>;
  },
): Promise<ApiResult<ClassTimetableUploadResponse>> {
  return apiRequest<ClassTimetableUploadResponse>(`/classes/${classId}/timetable`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function sendClassReminder(
  classId: string,
  body: { title: string; message?: string; scheduledFor?: string },
): Promise<ApiResult<{ id: string; scheduledFor: string }>> {
  return apiRequest<{ id: string; scheduledFor: string }>(`/classes/${classId}/reminders`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchClassMessages(classId: string): Promise<
  ApiResult<{
    messages: ClassMessageDto[];
    canSendMessages: boolean;
    permissions: {
      whoCanSendMessages: string;
      whoCanEditInfo: string;
      whoCanPostResources: string;
    };
  }>
> {
  return apiRequest(`/classes/${classId}/messages`);
}

export function sendClassMessage(
  classId: string,
  body: {
    body: string;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
    attachmentType?: string | null;
    linkedResourceId?: string | null;
  },
): Promise<ApiResult<{ message: ClassMessageDto }>> {
  return apiRequest<{ message: ClassMessageDto }>(`/classes/${classId}/messages`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}
