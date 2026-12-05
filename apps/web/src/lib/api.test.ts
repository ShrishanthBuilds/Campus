import { afterEach, describe, expect, it, vi } from "vitest";
import { apiBaseUrl, fetchCurrentUser, loginWithPasswordApi } from "./api";

describe("web api client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("resolves apiBaseUrl", () => {
    expect(apiBaseUrl()).toMatch(/^https?:\/\//);
  });

  it("returns parsed ApiResult on fetchCurrentUser success", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            ok: true,
            data: {
              user: {
                id: "u1",
                email: "student@smartcampus.local",
                name: "Demo Student",
                photoUrl: null,
                role: "student",
                accountStatus: "active",
                emailVerified: true,
                branchIds: [],
                whatsappAccount: null,
              },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    const res = await fetchCurrentUser();
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.data.user.email).toBe("student@smartcampus.local");
    }
  });

  it("maps network errors to structured ApiFailure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));

    const res = await loginWithPasswordApi({
      email: "user@example.com",
      password: "Password@123",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("INTERNAL_ERROR");
    }
  });
});
