import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiBaseUrl,
  apiRequest,
  clearApiCache,
  fetchCurrentUser,
  loginWithPasswordApi,
  setApiCacheEnabledForTest,
} from "./api";

describe("web api client", () => {
  afterEach(() => {
    setApiCacheEnabledForTest(false);
    clearApiCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("resolves apiBaseUrl", () => {
    expect(apiBaseUrl()).toMatch(/^https?:\/\//);
  });

  it("uses same-origin /api/backend proxy when served from a remote hostname", () => {
    vi.stubGlobal("window", { location: { hostname: "smartcampus-web-c25i.onrender.com" } });
    expect(apiBaseUrl()).toBe("/api/backend");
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

  it("coalesces concurrent GET requests and invalidates cache after mutations", async () => {
    setApiCacheEnabledForTest(true);
    let calls = 0;
    const fetchMock = vi.fn().mockImplementation(async () => {
      calls += 1;
      return new Response(JSON.stringify({ ok: true, data: { items: [`item-${calls}`] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const [r1, r2] = await Promise.all([
      apiRequest<{ items: string[] }>("/classes"),
      apiRequest<{ items: string[] }>("/classes"),
    ]);
    expect(r1.ok && r2.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Subsequent GET inside fresh TTL uses cache
    await apiRequest<{ items: string[] }>("/classes");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Mutation invalidates related cached GET prefixes
    await apiRequest<{ id: string }>("/classes", {
      method: "POST",
      body: JSON.stringify({ name: "CS-101" }),
    });
    await apiRequest<{ items: string[] }>("/classes");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
