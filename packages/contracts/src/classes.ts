export const WHO_CAN_SEND_MESSAGES = ["everyone", "teachers_cr", "teachers_only"] as const;
export type WhoCanSendMessages = (typeof WHO_CAN_SEND_MESSAGES)[number];

export const WHO_CAN_EDIT_INFO = ["teachers_only", "teachers_cr", "everyone"] as const;
export type WhoCanEditInfo = (typeof WHO_CAN_EDIT_INFO)[number];

export const WHO_CAN_POST_RESOURCES = ["everyone", "teachers_cr", "teachers_only"] as const;
export type WhoCanPostResources = (typeof WHO_CAN_POST_RESOURCES)[number];

export interface ClassPermissionsDto {
  readonly whoCanSendMessages: WhoCanSendMessages;
  readonly whoCanEditInfo: WhoCanEditInfo;
  readonly whoCanPostResources: WhoCanPostResources;
}

export interface ClassTeacherMemberDto {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly publicCode: string | null;
  readonly isOwner: boolean;
}

export interface ClassStudentMemberDto {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly isProfilePublic?: boolean;
  readonly photoUrl?: string | null;
  readonly isCr: boolean;
}

export interface ClassTimetableEntryDto {
  readonly day: string;
  readonly timeSlot: string;
  readonly subject: string;
  readonly room?: string | null;
  readonly teacherName?: string | null;
}

export interface ClassTimetableTimingRow {
  readonly id: string;
  readonly isBreak?: boolean;
  readonly replacedDefaultId?: string;
}

export interface ClassRoomDto {
  readonly id: string;
  readonly name: string;
  readonly originalName?: string;
  readonly personalAlias?: string | null;
  readonly description: string | null;
  readonly logoUrl: string | null;
  readonly collegeId: string;
  readonly collegeName: string | null;
  readonly branchId: string | null;
  readonly branchName: string | null;
  readonly semesterId: string | null;
  readonly semesterLabel: string | null;
  readonly studentInviteCode: string;
  readonly teacherInviteCode: string | null;
  readonly permissions: ClassPermissionsDto;
  readonly classTeacher: ClassTeacherMemberDto | null;
  readonly teachers: readonly ClassTeacherMemberDto[];
  readonly cr: {
    readonly id: string;
    readonly displayName: string;
    readonly email: string;
  } | null;
  readonly memberCount: number | null;
  readonly pendingMemberCount: number | null;
  readonly pendingMembers: readonly {
    readonly id: string;
    readonly studentId: string;
    readonly studentName: string;
    readonly studentEmail: string;
  }[];
  readonly publicMembers: readonly {
    readonly id: string;
    readonly name: string;
    readonly email: string;
    readonly photoUrl: string | null;
  }[];
  readonly classMembers: readonly ClassStudentMemberDto[];
  readonly fileCount: number | null;
  readonly eventCount: number | null;
  readonly myMembershipStatus: string | null;
  readonly isTeacherInClass: boolean;
  readonly isCrInClass: boolean;
  readonly createdAt: string;
  readonly timetableEntries: readonly ClassTimetableEntryDto[];
  readonly timetableTimings?: readonly ClassTimetableTimingRow[];
  readonly classSubjects?: readonly string[];
  readonly timetableSourceName: string | null;
  readonly timetableUpdatedAt: string | null;
}

export interface ClassMessageDto {
  readonly id: string;
  readonly classId: string;
  readonly senderId: string;
  readonly senderName: string;
  readonly senderRole: "admin" | "teacher" | "cr" | "student";
  readonly senderPhotoUrl: string | null;
  readonly body: string;
  readonly attachmentUrl: string | null;
  readonly attachmentName: string | null;
  readonly attachmentType: string | null;
  readonly linkedResourceId: string | null;
  readonly createdAt: string;
}

export interface ClassJoinLogDto {
  readonly id: string;
  readonly classId: string;
  readonly studentUserId: string;
  readonly studentName: string;
  readonly invitedByUserId: string | null;
  readonly invitedByName: string | null;
  readonly invitedByRole: "cr" | "teacher" | "admin" | null;
  readonly inviteCode: string;
  readonly joinedAt: string;
  readonly summary: string;
}

export interface ClassQrPayload {
  readonly classId: string;
  readonly studentInviteCode: string;
  readonly studentInvitePath: string;
  readonly studentQrDataUrl: string;
  readonly teacherInviteCode: string | null;
  readonly teacherInvitePath: string | null;
  readonly teacherQrDataUrl: string | null;
}

export interface RemoveClassMemberResponse {
  readonly classId: string;
  readonly removedUserId: string;
  readonly accountActive: true;
}

export interface CreateClassBody {
  readonly name: string;
  readonly collegeId: string;
  readonly branchId?: string | null;
  readonly semesterId?: string | null;
  readonly semesterNumber?: number | null;
  readonly description?: string | null;
  readonly logoUrl?: string | null;
  readonly whoCanSendMessages?: WhoCanSendMessages;
  readonly whoCanEditInfo?: WhoCanEditInfo;
  readonly whoCanPostResources?: WhoCanPostResources;
}

export interface UpdateClassBody {
  readonly name?: string;
  readonly scope?: "personal" | "class";
  readonly description?: string | null;
  readonly logoUrl?: string | null;
  readonly branchId?: string | null;
  readonly semesterId?: string | null;
  readonly semesterNumber?: number | null;
  readonly whoCanSendMessages?: WhoCanSendMessages;
  readonly whoCanEditInfo?: WhoCanEditInfo;
  readonly whoCanPostResources?: WhoCanPostResources;
}
