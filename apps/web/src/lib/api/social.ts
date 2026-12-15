import type { ApiResult } from "@smartcampus/contracts";
import { apiRequest } from "./client";

export interface FriendUserDto {
  id: string;
  displayName: string | null;
  email: string;
  publicCode: string | null;
  avatarUrl: string | null;
}

export interface FriendsOverviewPayload {
  me: FriendUserDto & { role: string };
  friends: FriendUserDto[];
  incomingRequests: Array<{ id: string; from: FriendUserDto; createdAt: string }>;
  outgoingRequests: Array<{ id: string; to: FriendUserDto; createdAt: string }>;
  groups: Array<{
    id: string;
    name: string;
    description: string | null;
    createdById: string;
    memberCount: number;
    members: FriendUserDto[];
    lastMessage: { body: string; createdAt: string; senderName: string | null } | null;
  }>;
  reminders: Array<{
    id: string;
    title: string;
    message: string | null;
    scheduledFor: string;
    scope: string;
  }>;
}

export function fetchFriendsOverview(): Promise<ApiResult<FriendsOverviewPayload>> {
  return apiRequest<FriendsOverviewPayload>("/friends");
}

export function searchStudents(q: string): Promise<ApiResult<{ results: FriendUserDto[] }>> {
  return apiRequest<{ results: FriendUserDto[] }>(`/friends/search?q=${encodeURIComponent(q)}`);
}

export function sendFriendRequest(
  targetUserId: string,
): Promise<ApiResult<{ id: string; status: string }>> {
  return apiRequest(`/friends/requests`, {
    method: "POST",
    body: JSON.stringify({ targetUserId }),
  });
}

export function decideFriendRequest(
  requestId: string,
  decision: "accepted" | "rejected",
): Promise<ApiResult<{ id: string; status: string }>> {
  return apiRequest(`/friends/requests/${requestId}/decide`, {
    method: "POST",
    body: JSON.stringify({ decision }),
  });
}

export function createStudentGroup(input: {
  name: string;
  description?: string;
  memberIds: string[];
}): Promise<ApiResult<{ id: string; name: string }>> {
  return apiRequest(`/friends/groups`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function fetchGroupMessages(groupId: string): Promise<
  ApiResult<{
    messages: Array<{
      id: string;
      body: string;
      taggedEventId: string | null;
      reminderAt: string | null;
      createdAt: string;
      sender: { id: string; displayName: string | null; publicCode: string | null };
    }>;
  }>
> {
  return apiRequest(`/friends/groups/${groupId}/messages`);
}

export function sendGroupMessage(
  groupId: string,
  input: { body: string; taggedEventId?: string; reminderAt?: string },
): Promise<ApiResult<{ id: string }>> {
  return apiRequest(`/friends/groups/${groupId}/messages`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function createPersonalReminder(input: {
  title: string;
  message?: string;
  scheduledFor: string;
}): Promise<ApiResult<{ id: string; title: string; scheduledFor: string }>> {
  return apiRequest(`/friends/reminders`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export interface AssistantTokenQuota {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
  lastRequestTokens?: number;
}

export interface AssistantChatResponse {
  reply: string;
  role: string;
  modelUsed?: string;
  tokenUsage?: AssistantTokenQuota;
  actionPerformed?: { kind: string; id: string; title: string; when?: string };
  referencedFiles: Array<{
    id: string;
    originalFilename: string;
    detectedSubject: string | null;
    detectedModule: string | null;
    aiSummary: string | null;
  }>;
}

export function fetchAssistantQuota(): Promise<ApiResult<{ quota: AssistantTokenQuota }>> {
  return apiRequest<{ quota: AssistantTokenQuota }>("/assistant/quota");
}

export function sendAssistantMessage(input: {
  message: string;
  fileId?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
}): Promise<ApiResult<AssistantChatResponse>> {
  return apiRequest<AssistantChatResponse>("/assistant/chat", {
    method: "POST",
    body: JSON.stringify(input),
  });
}
