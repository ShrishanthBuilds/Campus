import type {
  AccountStatus,
  AdminTelemetryPayload,
  AdminUserSummary,
  AdminWhatsAppStatusPayload,
  AiCapabilities,
  AiConnectionTestResultDto,
  AiFallbackTargetDto,
  AiOverviewPayload,
  AiProviderType,
  AiTaskType,
  ApiResult,
  UserRole,
} from "@smartcampus/contracts";
import { apiBaseUrl, apiRequest } from "./client";

export function fetchAdminUsers(): Promise<ApiResult<{ users: AdminUserSummary[] }>> {
  return apiRequest<{ users: AdminUserSummary[] }>("/admin/users");
}

export function updateAdminUserRole(userId: string, role: UserRole): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/admin/users/${userId}/role`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export function updateAdminUserStatus(
  userId: string,
  accountStatus: AccountStatus,
): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>(`/admin/users/${userId}/status`, {
    method: "PATCH",
    body: JSON.stringify({ accountStatus }),
  });
}

export function fetchAiOverview(): Promise<ApiResult<AiOverviewPayload>> {
  return apiRequest<AiOverviewPayload>("/admin/ai/overview");
}

export function createAiProvider(body: {
  providerType: AiProviderType;
  displayName: string;
  apiKey?: string;
  keyLabel?: string;
  baseUrl?: string;
  organizationId?: string;
  defaultModelId?: string;
}): Promise<ApiResult<{ providerId: string }>> {
  return apiRequest<{ providerId: string }>("/admin/ai/providers", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateAiProvider(
  id: string,
  body: {
    displayName?: string;
    baseUrl?: string | null;
    organizationId?: string | null;
    defaultModelId?: string | null;
    isActive?: boolean;
  },
): Promise<ApiResult<{ updated: boolean }>> {
  return apiRequest<{ updated: boolean }>(`/admin/ai/providers/${id}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteAiProvider(
  id: string,
  force = false,
): Promise<ApiResult<{ deleted: boolean }>> {
  return apiRequest<{ deleted: boolean }>(
    `/admin/ai/providers/${id}${force ? "?force=true" : ""}`,
    { method: "DELETE" },
  );
}

export function addAiProviderKey(
  providerId: string,
  body: { label: string; apiKey: string; priority?: number },
): Promise<ApiResult<{ key: { id: string } }>> {
  return apiRequest<{ key: { id: string } }>(`/admin/ai/providers/${providerId}/keys`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function updateAiProviderKey(
  providerId: string,
  keyId: string,
  body: { label?: string; apiKey?: string; isActive?: boolean; priority?: number },
): Promise<ApiResult<{ key: { id: string } }>> {
  return apiRequest<{ key: { id: string } }>(`/admin/ai/providers/${providerId}/keys/${keyId}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteAiProviderKey(
  providerId: string,
  keyId: string,
): Promise<ApiResult<{ deleted: boolean }>> {
  return apiRequest<{ deleted: boolean }>(`/admin/ai/providers/${providerId}/keys/${keyId}`, {
    method: "DELETE",
  });
}

export function testAiProvider(
  providerId: string,
  body?: { keyId?: string; modelId?: string; prompt?: string; activateOnSuccess?: boolean },
): Promise<ApiResult<{ result: AiConnectionTestResultDto }>> {
  return apiRequest<{ result: AiConnectionTestResultDto }>(
    `/admin/ai/providers/${providerId}/test`,
    {
      method: "POST",
      body: JSON.stringify(body ?? {}),
    },
  );
}

export function discoverAiModels(
  providerId: string,
): Promise<ApiResult<{ discoveredCount: number }>> {
  return apiRequest<{ discoveredCount: number }>(
    `/admin/ai/providers/${providerId}/models/discover`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export function addManualAiModel(
  providerId: string,
  body: {
    modelId: string;
    displayName?: string;
    contextWindow?: number;
    capabilities?: AiCapabilities;
  },
): Promise<ApiResult<{ model: { id: string } }>> {
  return apiRequest<{ model: { id: string } }>(`/admin/ai/providers/${providerId}/models`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function toggleAiModel(
  providerId: string,
  modelDbId: string,
  isEnabled: boolean,
): Promise<ApiResult<{ updated: boolean }>> {
  return apiRequest<{ updated: boolean }>(`/admin/ai/providers/${providerId}/models/${modelDbId}`, {
    method: "PATCH",
    body: JSON.stringify({ isEnabled }),
  });
}

export function removeAiModel(
  providerId: string,
  modelDbId: string,
): Promise<ApiResult<{ removed: boolean }>> {
  return apiRequest<{ removed: boolean }>(`/admin/ai/providers/${providerId}/models/${modelDbId}`, {
    method: "DELETE",
  });
}

export function updateAiTaskRoute(
  taskType: AiTaskType,
  body: {
    isEnabled: boolean;
    primaryProviderId: string | null;
    primaryModelId: string | null;
    fallbackOrder: AiFallbackTargetDto[];
  },
): Promise<ApiResult<{ route: unknown }>> {
  return apiRequest<{ route: unknown }>(`/admin/ai/routing/${taskType}`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}

export function testAiTaskRoute(
  taskType: AiTaskType,
): Promise<ApiResult<{ result: AiConnectionTestResultDto }>> {
  return apiRequest<{ result: AiConnectionTestResultDto }>(`/admin/ai/routing/${taskType}/test`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchAdminTelemetry(): Promise<ApiResult<AdminTelemetryPayload>> {
  return apiRequest<AdminTelemetryPayload>("/admin/telemetry");
}

export function updateAdminTeacherBranches(
  userId: string,
  branchIds: string[],
): Promise<ApiResult<{ userId: string; branchIds: string[] }>> {
  return apiRequest<{ userId: string; branchIds: string[] }>(
    `/admin/users/${userId}/teacher-branches`,
    {
      method: "PUT",
      body: JSON.stringify({ branchIds }),
    },
  );
}

export function updateAdminEmailVerified(
  userId: string,
  emailVerified: boolean,
): Promise<ApiResult<{ userId: string; emailVerified: boolean }>> {
  return apiRequest<{ userId: string; emailVerified: boolean }>(
    `/admin/users/${userId}/verify-email`,
    {
      method: "PATCH",
      body: JSON.stringify({ emailVerified }),
    },
  );
}

export function recordGuestVisit(): void {
  void fetch(`${apiBaseUrl()}/telemetry/guest-visit`, {
    method: "POST",
    keepalive: true,
  }).catch(() => undefined);
}

export function fetchAdminWhatsAppStatus(): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/status");
}

export function connectAdminWhatsApp(): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/connect", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function disconnectAdminWhatsApp(): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/disconnect", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function logoutAdminWhatsApp(): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/logout", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updateAdminWhatsAppGroupsEnabled(
  groupsEnabled: boolean,
): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/groups/settings", {
    method: "PATCH",
    body: JSON.stringify({ groupsEnabled }),
  });
}

export function addAdminWhatsAppAllowedGroup(
  groupJid: string,
  name: string,
): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>("/admin/whatsapp/groups", {
    method: "POST",
    body: JSON.stringify({ groupJid, name }),
  });
}

export function deleteAdminWhatsAppAllowedGroup(
  id: string,
): Promise<ApiResult<AdminWhatsAppStatusPayload>> {
  return apiRequest<AdminWhatsAppStatusPayload>(`/admin/whatsapp/groups/${id}`, {
    method: "DELETE",
  });
}

// ---------------------------------------------------------------------------
// Custom Institution Onboarding, Classes, Friends, Reminders & Assistant
// ---------------------------------------------------------------------------

export interface CustomInstitutionPayload {
  readonly university: { readonly id: string; readonly name: string; readonly code: string };
  readonly college: {
    readonly id: string;
    readonly universityId: string;
    readonly name: string;
    readonly code: string;
  };
  readonly branch: {
    readonly id: string;
    readonly collegeId: string;
    readonly name: string;
    readonly code: string;
  };
  readonly semester: {
    readonly id: string;
    readonly branchId: string;
    readonly name: string;
    readonly code: string;
    readonly academicYear: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly isActive: boolean;
  };
  readonly section: {
    readonly id: string;
    readonly branchId: string;
    readonly semesterId: string;
    readonly name: string;
  };
}

export function createCustomInstitution(body: {
  readonly collegeName: string;
  readonly kind?: "engineering" | "medical" | "multi" | "other";
  readonly branchName: string;
  readonly semesterNumber?: number;
  readonly sectionName?: string;
}): Promise<ApiResult<CustomInstitutionPayload>> {
  return apiRequest<CustomInstitutionPayload>("/onboarding/custom-institution", {
    method: "POST",
    body: JSON.stringify(body),
  });
}
