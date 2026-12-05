import type {
  AcademicCatalogPayload,
  ApiResult,
  AuthMePayload,
  ForgotPasswordPayload,
  ForgotPasswordRequest,
  OtpChannel,
  PasswordAuthPayload,
  PasswordLoginRequest,
  PasswordRegisterRequest,
  ResetPasswordPayload,
  ResetPasswordRequest,
  StudentRegistrationPayload,
  StudentRegistrationRequest,
  TeacherAccessStatusPayload,
  TeacherHodRequestsPayload,
  UserProfileDetailPayload,
  WhatsAppLinkRequestResponse,
  WhatsAppLinkVerifyResponse,
  WhatsAppUnlinkResponse,
} from "@smartcampus/contracts";
import { apiBaseUrl, apiRequest } from "./client";

export function googleSignInUrl(): string {
  return `${apiBaseUrl()}/auth/google/start?surface=web`;
}

export async function prepareGoogleSignIn(): Promise<string> {
  try {
    const res = await fetch("/api/auth/start", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { authorizationUrl?: string };
      };
      if (json.ok && json.data?.authorizationUrl) {
        return json.data.authorizationUrl;
      }
    }
  } catch {
    // Fall back to direct backend redirect URL if same-origin start route is unavailable.
  }
  return googleSignInUrl();
}

export async function startGoogleSignIn(): Promise<void> {
  const url = await prepareGoogleSignIn();
  window.location.assign(url);
}

async function sameOriginAuthPost<T>(action: string, body: unknown): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`/api/auth/${action}`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return (await response.json()) as ApiResult<T>;
  } catch {
    return {
      ok: false,
      error: {
        code: "INTERNAL_ERROR",
        message: "Unable to reach the SmartCampus authentication service",
      },
    };
  }
}

export function loginWithPasswordApi(
  body: PasswordLoginRequest,
): Promise<ApiResult<PasswordAuthPayload>> {
  return sameOriginAuthPost<PasswordAuthPayload>("login", body);
}

export function registerWithPasswordApi(
  body: PasswordRegisterRequest,
): Promise<ApiResult<PasswordAuthPayload>> {
  return sameOriginAuthPost<PasswordAuthPayload>("register", body);
}

export function forgotPasswordApi(
  body: ForgotPasswordRequest,
): Promise<ApiResult<ForgotPasswordPayload>> {
  return sameOriginAuthPost<ForgotPasswordPayload>("forgot-password", body);
}

export function resetPasswordApi(
  body: ResetPasswordRequest,
): Promise<ApiResult<ResetPasswordPayload>> {
  return sameOriginAuthPost<ResetPasswordPayload>("reset-password", body);
}

export function fetchCurrentUser(): Promise<ApiResult<AuthMePayload>> {
  return apiRequest<AuthMePayload>("/auth/me");
}

export function logoutSession(): Promise<ApiResult<{ revokedCount: number }>> {
  return apiRequest<{ revokedCount: number }>("/auth/logout", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function fetchOnboardingCatalog(): Promise<ApiResult<AcademicCatalogPayload>> {
  return apiRequest<AcademicCatalogPayload>("/onboarding/catalog");
}

export function fetchStudentRegistrationStatus(): Promise<ApiResult<StudentRegistrationPayload>> {
  return apiRequest<StudentRegistrationPayload>("/students/registration-status");
}

export function submitStudentRegistration(
  body: StudentRegistrationRequest,
): Promise<ApiResult<StudentRegistrationPayload>> {
  return apiRequest<StudentRegistrationPayload>("/students/register", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function fetchTeacherAccessStatus(): Promise<ApiResult<TeacherAccessStatusPayload>> {
  return apiRequest<TeacherAccessStatusPayload>("/teachers/access-status");
}

export function submitTeacherAccessRequest(branchId: string): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>("/teachers/request-access", {
    method: "POST",
    body: JSON.stringify({ branchId }),
  });
}

export function fetchMyHodRequests(): Promise<ApiResult<TeacherHodRequestsPayload>> {
  return apiRequest<TeacherHodRequestsPayload>("/teachers/hod-requests");
}

export function submitHodRequest(input: {
  readonly branchId: string;
  readonly note?: string;
}): Promise<ApiResult<unknown>> {
  return apiRequest<unknown>("/teachers/request-hod", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function requestWhatsAppOtp(
  phoneNumber: string,
  channel: OtpChannel,
): Promise<ApiResult<WhatsAppLinkRequestResponse>> {
  return apiRequest<WhatsAppLinkRequestResponse>("/auth/whatsapp/link/request", {
    method: "POST",
    body: JSON.stringify({ phoneNumber, channel }),
  });
}

export function verifyWhatsAppOtp(
  verificationId: string,
  otp: string,
): Promise<ApiResult<WhatsAppLinkVerifyResponse>> {
  return apiRequest<WhatsAppLinkVerifyResponse>("/auth/whatsapp/link/verify", {
    method: "POST",
    body: JSON.stringify({ verificationId, otp }),
  });
}

export function unlinkWhatsApp(): Promise<ApiResult<WhatsAppUnlinkResponse>> {
  return apiRequest<WhatsAppUnlinkResponse>("/auth/whatsapp/unlink", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function updateProfilePrivacy(
  isProfilePublic: boolean,
): Promise<ApiResult<{ id: string; isProfilePublic: boolean }>> {
  return apiRequest<{ id: string; isProfilePublic: boolean }>("/auth/profile/privacy", {
    method: "PATCH",
    body: JSON.stringify({ isProfilePublic }),
  });
}

export function fetchUserProfile(): Promise<ApiResult<UserProfileDetailPayload>> {
  return apiRequest<UserProfileDetailPayload>("/auth/profile", { method: "GET" });
}

export interface UpdateUserProfileInput {
  readonly name?: string;
  readonly photoUrl?: string | null;
  readonly tag?: string | null;
  readonly bio?: string | null;
  readonly githubUrl?: string | null;
  readonly linkedinUrl?: string | null;
  readonly isProfilePublic?: boolean;
  readonly academic?: {
    readonly universityId: string;
    readonly collegeId: string;
    readonly branchId: string;
    readonly semesterId: string;
    readonly sectionId: string;
    readonly rollNumber: string;
  };
}

export function updateUserProfile(
  input: UpdateUserProfileInput,
): Promise<ApiResult<UserProfileDetailPayload>> {
  return apiRequest<UserProfileDetailPayload>("/auth/profile", {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}
