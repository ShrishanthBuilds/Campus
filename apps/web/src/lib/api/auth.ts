import type {
  AcademicCatalogPayload,
  ApiResult,
  AuthenticatedUser,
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

export type PreviewRole = "admin" | "hod" | "teacher" | "cr" | "student";

const PREVIEW_ROLE_KEY = "sc_preview_role";
const PROFILE_OVERRIDE_PREFIX = "sc_profile_override_";

export interface ProfileOverride {
  readonly name?: string;
  readonly photoUrl?: string | null;
  readonly college?: string;
  readonly department?: string;
  readonly semester?: string;
  readonly batchYear?: string;
  readonly githubUrl?: string | null;
  readonly bio?: string | null;
}

export function getProfileOverride(userId: string): ProfileOverride | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_OVERRIDE_PREFIX}${userId}`);
    if (!raw) return null;
    return JSON.parse(raw) as ProfileOverride;
  } catch {
    return null;
  }
}

export function setProfileOverride(userId: string, patch: ProfileOverride): void {
  if (typeof window === "undefined") return;
  try {
    const prev = getProfileOverride(userId) ?? {};
    const next: ProfileOverride = {
      ...prev,
      ...patch,
    };
    window.localStorage.setItem(`${PROFILE_OVERRIDE_PREFIX}${userId}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new Event("sc-auth-changed"));
}

function applyProfileOverride(user: AuthenticatedUser): AuthenticatedUser {
  const ov = getProfileOverride(user.id);
  if (!ov) return user;
  return {
    ...user,
    name: ov.name && ov.name.trim().length > 0 ? ov.name : user.name,
    photoUrl: ov.photoUrl !== undefined ? ov.photoUrl : user.photoUrl,
    githubUrl: ov.githubUrl !== undefined ? ov.githubUrl : user.githubUrl,
    bio: ov.bio !== undefined ? ov.bio : user.bio,
  };
}

const PREVIEW_USERS: Record<PreviewRole, AuthenticatedUser> = {
  admin: {
    id: "preview-admin-1",
    email: "admin@smartcampus.local",
    name: "Campus Admin (Preview)",
    photoUrl: null,
    role: "admin",
    accountStatus: "active",
    emailVerified: true,
    branchIds: ["cs-branch-1"],
    whatsappAccount: null,
  },
  hod: {
    id: "preview-hod-1",
    email: "hod.cse@smartcampus.local",
    name: "Dr. Meera Iyer (HOD)",
    photoUrl: null,
    role: "hod",
    accountStatus: "active",
    emailVerified: true,
    branchIds: ["cs-branch-1"],
    whatsappAccount: null,
  },
  teacher: {
    id: "preview-teacher-1",
    email: "ananya.rao@smartcampus.local",
    name: "Prof. Ananya Rao",
    photoUrl: null,
    role: "teacher",
    accountStatus: "active",
    emailVerified: true,
    branchIds: ["cs-branch-1"],
    whatsappAccount: null,
    teacherVerificationStatus: "approved",
  },
  cr: {
    id: "preview-cr-1",
    email: "rohan.cr@smartcampus.local",
    name: "Rohan Verma (CR)",
    photoUrl: null,
    role: "cr",
    accountStatus: "active",
    emailVerified: true,
    branchIds: ["cs-branch-1"],
    whatsappAccount: null,
  },
  student: {
    id: "preview-student-1",
    email: "student@smartcampus.local",
    name: "Aarav Sharma (Student)",
    photoUrl: null,
    role: "student",
    accountStatus: "active",
    emailVerified: true,
    branchIds: ["cs-branch-1"],
    whatsappAccount: null,
  },
};

export function getPreviewRole(): PreviewRole | null {
  if (typeof window === "undefined") return null;
  const raw = sessionStorage.getItem(PREVIEW_ROLE_KEY);
  if (raw === "admin" || raw === "hod" || raw === "teacher" || raw === "cr" || raw === "student") {
    return raw;
  }
  return null;
}

export function setPreviewRole(role: PreviewRole | null): void {
  if (typeof window === "undefined") return;
  invalidateCurrentUserCache();
  if (role === null) {
    sessionStorage.removeItem(PREVIEW_ROLE_KEY);
  } else {
    sessionStorage.setItem(PREVIEW_ROLE_KEY, role);
    sessionStorage.removeItem("sc_guest_demo");
  }
  window.dispatchEvent(new Event("sc-auth-changed"));
}

export function googleSignInUrl(): string {
  return `${apiBaseUrl()}/auth/google/start?surface=web`;
}

export type GoogleSignInPrepResult =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string };

export async function prepareGoogleSignInSafe(): Promise<GoogleSignInPrepResult> {
  try {
    const res = await fetch("/api/auth/start", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { authorizationUrl?: string };
      error?: { code?: string; message?: string };
    };
    if (res.ok && json.ok && json.data?.authorizationUrl) {
      return { ok: true, url: json.data.authorizationUrl };
    }
    return {
      ok: false,
      message:
        json.error?.message ||
        "Google Sign-In is unavailable because the backend or Google OAuth is not configured. Use Email/Password or a Frontend Preview role below.",
    };
  } catch {
    return {
      ok: false,
      message:
        "Google Sign-In is unavailable in frontend-only mode. Use a Frontend Preview role below to test Admin, HOD, Teacher, or Student.",
    };
  }
}

export async function prepareGoogleSignIn(): Promise<string> {
  const result = await prepareGoogleSignInSafe();
  if (result.ok) return result.url;
  throw new Error(result.message);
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

let currentUserInFlight: Promise<ApiResult<AuthMePayload>> | null = null;

export function invalidateCurrentUserCache(): void {
  currentUserInFlight = null;
}

if (typeof window !== "undefined") {
  window.addEventListener("sc-auth-changed", invalidateCurrentUserCache);
  window.addEventListener("sc-role-synced", invalidateCurrentUserCache);
}

export async function fetchCurrentUser(): Promise<ApiResult<AuthMePayload>> {
  const previewRole = getPreviewRole();
  if (previewRole) {
    return { ok: true, data: { user: applyProfileOverride(PREVIEW_USERS[previewRole]) } };
  }
  if (!currentUserInFlight) {
    currentUserInFlight = apiRequest<AuthMePayload>("/auth/me").finally(() => {
      currentUserInFlight = null;
    });
  }
  const res = await currentUserInFlight;
  if (res.ok) {
    return { ok: true, data: { user: applyProfileOverride(res.data.user) } };
  }
  return res;
}

export async function logoutSession(): Promise<ApiResult<{ revokedCount: number }>> {
  invalidateCurrentUserCache();
  if (getPreviewRole()) {
    setPreviewRole(null);
    return { ok: true, data: { revokedCount: 0 } };
  }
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
