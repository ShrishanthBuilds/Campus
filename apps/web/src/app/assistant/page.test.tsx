import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AssistantPage from "./page";

describe("AssistantPage chat UI", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Element.prototype.scrollIntoView = vi.fn();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders a chat interface with upload button above the message box and sends messages", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/auth/me")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                user: {
                  id: "u1",
                  email: "stu@example.com",
                  name: "Student One",
                  role: "student",
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/assistant/quota")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                quota: {
                  used: 500,
                  limit: 20000,
                  remaining: 19500,
                  resetAt: "2026-12-09T00:00:00.000Z",
                },
              },
            }),
            { status: 200 },
          );
        }
        if (url.endsWith("/assistant/chat")) {
          return new Response(
            JSON.stringify({
              ok: true,
              data: {
                reply: "Binary search trees maintain sorted order.",
                modelUsed: "groq:llama-3.3-70b",
                tokenUsage: {
                  used: 620,
                  limit: 20000,
                  remaining: 19380,
                  resetAt: "2026-12-09T00:00:00.000Z",
                  lastRequestTokens: 120,
                },
              },
            }),
            { status: 200 },
          );
        }
        return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
      }),
    );

    render(<AssistantPage />);

    const uploadInput = await screen.findByLabelText(/Upload PDF or file/i);
    const messageBox = screen.getByLabelText(/Message SmartCampus AI/i);

    // Upload button appears above the message box in DOM order
    expect(
      Boolean(uploadInput.compareDocumentPosition(messageBox) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);

    expect(screen.getByText(/How can I help you today\?/i)).toBeTruthy();

    fireEvent.change(messageBox, { target: { value: "Explain BST" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/i }));

    await waitFor(() => {
      expect(screen.getByText("Explain BST")).toBeTruthy();
      expect(screen.getByText("Binary search trees maintain sorted order.")).toBeTruthy();
    });
  });
});
