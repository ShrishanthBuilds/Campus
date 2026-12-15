import type { ApiResult, ClassJoinLogDto } from "@smartcampus/contracts";
import { apiBaseUrl, apiRequest } from "./client";

export interface CustomInstitutionPayload {
  university: { id: string; name: string; code: string };
  college: { id: string; universityId: string; name: string; code: string };
  branch: { id: string; collegeId: string; name: string; code: string };
  semester: { id: string; number: number; label: string; isActive: boolean };
  section: { id: string; branchId: string; semesterId: string; name: string };
}

export function createCustomInstitution(input: {
  collegeName: string;
  kind?: "engineering" | "medical" | "multi" | "other";
  branchName: string;
  semesterNumber?: number;
  sectionName?: string;
}): Promise<ApiResult<CustomInstitutionPayload>> {
  return apiRequest<CustomInstitutionPayload>("/onboarding/custom-institution", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface ClassTimetableEntryDto {
  dayLabel: string;
  timeSlot: string;
  subjectLabel: string;
}

export interface PendingClassMemberDto {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
}

export interface PublicClassMemberDto {
  id: string;
  name: string;
  email: string;
  photoUrl: string | null;
}

export interface ClassMemberDetailDto {
  id: string;
  name: string;
  email: string;
  isProfilePublic: boolean;
}

export interface AssociationClassDto {
  id: string;
  associationId: string;
  name: string;
  inviteCode: string;
  branchId: string | null;
  branchName: string | null;
  semesterId: string | null;
  semesterLabel: string | null;
  classTeacher: {
    id: string;
    displayName: string | null;
    email: string;
    publicCode: string | null;
  } | null;
  cr?: {
    id: string;
    displayName: string | null;
    email: string;
  } | null;
  memberCount: number | null;
  pendingMemberCount: number | null;
  pendingMembers?: PendingClassMemberDto[];
  publicMembers?: PublicClassMemberDto[];
  classMembers?: ClassMemberDetailDto[];
  fileCount: number | null;
  eventCount: number | null;
  myMembershipStatus: string | null;
  createdAt?: string;
  timetableEntries?: ClassTimetableEntryDto[];
  timetableSourceName?: string | null;
  timetableUpdatedAt?: string | null;
}

export interface AssociationDto {
  id: string;
  name: string;
  collegeId: string;
  collegeName: string;
  headTeacherId: string;
  headTeacherName: string | null;
  createdByName?: string | null;
  createdAt: string;
  classes: AssociationClassDto[];
}

export interface ClassTeacherRequestDto {
  id: string;
  classId: string;
  className: string;
  associationName: string;
  teacherId: string;
  teacherName: string | null;
  teacherEmail: string;
  note: string | null;
  status: string;
  createdAt: string;
}

export interface AssociationsPayload {
  associations: AssociationDto[];
  teacherRequests: ClassTeacherRequestDto[];
  teachers: Array<{
    id: string;
    displayName: string | null;
    email: string;
    publicCode: string | null;
  }>;
  summary: {
    associationCount: number;
    classCount: number;
    totalStudents: number;
    totalFiles: number;
    totalEvents: number;
  } | null;
}

export function fetchAssociations(): Promise<ApiResult<AssociationsPayload>> {
  return apiRequest<AssociationsPayload>("/associations");
}

export function createAssociation(input: {
  name: string;
  collegeId: string;
  classCount: number;
  classNames?: string[];
  branchId?: string;
  semesterId?: string;
}): Promise<ApiResult<{ id: string; name: string }>> {
  return apiRequest<{ id: string; name: string }>("/associations", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function renameAssociation(
  id: string,
  name: string,
): Promise<ApiResult<{ id: string; name: string }>> {
  return apiRequest<{ id: string; name: string }>(`/associations/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ name }),
  });
}

export function updateAssociationClass(
  classId: string,
  input: {
    name?: string;
    branchId?: string | null;
    semesterId?: string | null;
    classTeacherId?: string | null;
  },
): Promise<ApiResult<{ id: string; name: string }>> {
  return apiRequest<{ id: string; name: string }>(`/associations/classes/${classId}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export function requestClassTeacher(
  classId: string,
  note?: string,
): Promise<ApiResult<{ id: string }>> {
  return apiRequest<{ id: string }>(`/associations/classes/${classId}/teacher-requests`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export function decideClassTeacherRequest(
  requestId: string,
  decision: "approved" | "rejected",
): Promise<ApiResult<{ id: string; status: string }>> {
  return apiRequest<{ id: string; status: string }>(
    `/associations/teacher-requests/${requestId}/decide`,
    {
      method: "POST",
      body: JSON.stringify({ decision }),
    },
  );
}

export function decideClassMember(
  classId: string,
  memberId: string,
  decision: "accept" | "reject",
): Promise<ApiResult<{ decided: boolean }>> {
  return apiRequest<{ decided: boolean }>(
    `/associations/classes/${classId}/members/${memberId}/decide`,
    {
      method: "POST",
      body: JSON.stringify({ decision }),
    },
  );
}

export function assignClassCr(
  classId: string,
  crId: string | null,
): Promise<ApiResult<{ classId: string; crId: string | null }>> {
  return apiRequest<{ classId: string; crId: string | null }>(
    `/associations/classes/${classId}/assign-cr`,
    {
      method: "POST",
      body: JSON.stringify({ crId }),
    },
  );
}

export function leaveAssociationClass(
  classId: string,
): Promise<ApiResult<{ leftClassId: string }>> {
  return apiRequest<{ leftClassId: string }>(`/associations/classes/${classId}/leave`, {
    method: "POST",
  });
}

export async function uploadClassTimetable(
  classId: string,
  file: File,
): Promise<
  ApiResult<{
    classId: string;
    sourceName: string | null;
    updatedAt: string;
    entries: ClassTimetableEntryDto[];
  }>
> {
  const form = new FormData();
  form.append("file", file);
  const res = await fetch(`${apiBaseUrl()}/associations/classes/${classId}/timetable-upload`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  return res.json() as Promise<
    ApiResult<{
      classId: string;
      sourceName: string | null;
      updatedAt: string;
      entries: ClassTimetableEntryDto[];
    }>
  >;
}

export function fetchInviteDetails(
  inviteCode: string,
  ref?: string | null,
): Promise<
  ApiResult<{
    classId: string;
    className: string;
    associationName: string;
    collegeName: string;
    branchName: string | null;
    semesterLabel: string | null;
    teacherName: string | null;
    crId?: string | null;
    invitedBy?: { id: string; name: string; role: "cr" | "teacher" | "hod" } | null;
    memberCount: number;
    inviteCode: string;
  }>
> {
  const qs = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  return apiRequest(`/associations/join/${encodeURIComponent(inviteCode)}${qs}`);
}

export function joinByInviteCode(
  inviteCode: string,
  referrerUserId?: string | null,
): Promise<ApiResult<{ id: string; status: string }>> {
  return apiRequest(`/associations/join/${encodeURIComponent(inviteCode)}`, {
    method: "POST",
    body: JSON.stringify(referrerUserId ? { referrerUserId } : {}),
  });
}

export function removeClassMember(
  classId: string,
  userId: string,
): Promise<ApiResult<{ classId: string; removedUserId: string; accountActive: boolean }>> {
  return apiRequest(
    `/associations/classes/${encodeURIComponent(classId)}/members/${encodeURIComponent(userId)}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchClassJoinLogs(
  classId: string,
): Promise<ApiResult<{ joinLogs: ClassJoinLogDto[] }>> {
  return apiRequest(`/associations/classes/${encodeURIComponent(classId)}/join-logs`);
}

export function requestJoinClass(
  classId: string,
): Promise<ApiResult<{ id: string; status: string }>> {
  return apiRequest(`/associations/classes/${classId}/request-join`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function sendClassReminder(
  classId: string,
  input: { title: string; message?: string; scheduledFor?: string },
): Promise<ApiResult<{ id: string; scheduledFor: string }>> {
  return apiRequest(`/associations/classes/${classId}/reminders`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}
