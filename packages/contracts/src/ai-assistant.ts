export type AiChatWarningLevel = "none" | "50" | "90" | "100";

export type AiChatMessageRole = "user" | "assistant";

export interface AiAssistantHistoryTurn {
  readonly role: AiChatMessageRole;
  readonly content: string;
}

export interface AiAssistantDraftAssignment {
  readonly title: string;
  readonly subjectLabel: string | null;
  readonly dueAt: string;
  readonly description: string;
  readonly classId: string | null;
  readonly className: string | null;
}

export type AiAssistantActionKind =
  | "none"
  | "draft_assignment"
  | "create_assignment"
  | "create_event"
  | "create_class"
  | "permission_denied";

export interface AiAssistantActionOutcome {
  readonly kind: AiAssistantActionKind;
  readonly executed: boolean;
  readonly summary: string;
  readonly createdEventId?: string | null;
  readonly createdAssignmentId?: string | null;
  readonly classId?: string | null;
  readonly className?: string | null;
  readonly studentInviteCode?: string | null;
  readonly teacherInviteCode?: string | null;
  readonly draftAssignment?: AiAssistantDraftAssignment | null;
}

export interface AiAssistantChatRequest {
  readonly message: string;
  readonly mode?: "general" | "assignment_builder";
  readonly classId?: string;
  readonly history?: readonly AiAssistantHistoryTurn[];
  readonly voiceMode?: boolean;
}

export interface AiAssistantChatResponse {
  readonly reply: string;
  readonly warningLevel: AiChatWarningLevel;
  readonly warningMessage: string | null;
  readonly action: AiAssistantActionOutcome;
}
