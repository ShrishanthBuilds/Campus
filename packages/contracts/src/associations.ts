export interface ClassJoinLogDto {
  readonly id: string;
  readonly classId: string;
  readonly studentUserId: string;
  readonly studentName: string;
  readonly invitedByUserId: string | null;
  readonly invitedByName: string | null;
  readonly invitedByRole: "cr" | "teacher" | "hod" | "admin" | null;
  readonly inviteCode: string;
  readonly joinedAt: string;
  readonly summary: string;
}

export interface RemoveClassMemberResponse {
  readonly classId: string;
  readonly removedUserId: string;
  readonly accountActive: true;
}
