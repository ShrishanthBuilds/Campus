import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AiAssistantModal } from "./AiAssistantModal";
import type {
  SpeechRecognitionErrorEvent,
  SpeechRecognitionInstance,
  SpeechRecognitionResultEvent,
  SpeechRecognitionResultLike,
  SpeechRecognitionResultListLike,
} from "./speech-utils";

const sendAiAssistantMessageMock = vi.fn();
const synthesizeAiSpeechMock = vi.fn();

vi.mock("../../lib/api", () => ({
  sendAiAssistantMessage: (...args: unknown[]) => sendAiAssistantMessageMock(...args),
  synthesizeAiSpeech: (...args: unknown[]) => synthesizeAiSpeechMock(...args),
}));

class MockSpeechRecognition implements SpeechRecognitionInstance {
  static instances: MockSpeechRecognition[] = [];

  lang = "en-US";
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onstart: ((event: Event) => void) | null = null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null = null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null = null;
  onend: ((event: Event) => void) | null = null;

  start = vi.fn(() => {
    this.onstart?.(new Event("start"));
  });

  stop = vi.fn(() => {
    this.onend?.(new Event("end"));
  });

  abort = vi.fn(() => {
    this.onend?.(new Event("end"));
  });

  constructor() {
    MockSpeechRecognition.instances.push(this);
  }

  emitTranscript(text: string, isFinal: boolean) {
    const alternative = { transcript: text, confidence: 0.96 };
    const result: SpeechRecognitionResultLike = {
      isFinal,
      length: 1,
      item: () => alternative,
      0: alternative,
    };
    const results: SpeechRecognitionResultListLike = {
      length: 1,
      item: () => result,
      0: result,
    };
    const event = Object.assign(new Event("result"), {
      resultIndex: 0,
      results,
    }) as SpeechRecognitionResultEvent;

    this.onresult?.(event);
  }
}

class MockSpeechSynthesisUtterance {
  text: string;
  lang = "en-US";
  voice: SpeechSynthesisVoice | null = null;
  rate = 1;
  pitch = 1;
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

const originalDescriptors = {
  SpeechRecognition: Object.getOwnPropertyDescriptor(window, "SpeechRecognition"),
  webkitSpeechRecognition: Object.getOwnPropertyDescriptor(window, "webkitSpeechRecognition"),
  speechSynthesis: Object.getOwnPropertyDescriptor(window, "speechSynthesis"),
  SpeechSynthesisUtterance: Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance"),
  matchMedia: Object.getOwnPropertyDescriptor(window, "matchMedia"),
  mediaDevices: Object.getOwnPropertyDescriptor(navigator, "mediaDevices"),
};

function restoreDescriptor(
  target: object,
  key: string,
  descriptor: PropertyDescriptor | undefined,
) {
  if (descriptor) {
    Object.defineProperty(target, key, descriptor);
  } else {
    Reflect.deleteProperty(target, key);
  }
}

let speakMock: ReturnType<typeof vi.fn>;
let cancelMock: ReturnType<typeof vi.fn>;
let resumeMock: ReturnType<typeof vi.fn>;
let getVoicesMock: ReturnType<typeof vi.fn>;

function installSpeechMocks(withRecognition = true) {
  MockSpeechRecognition.instances = [];
  speakMock = vi.fn((utterance: MockSpeechSynthesisUtterance) => {
    utterance.onstart?.();
  });
  cancelMock = vi.fn();
  resumeMock = vi.fn();
  getVoicesMock = vi.fn(() => [
    {
      default: true,
      lang: "en-US",
      localService: true,
      name: "Microsoft Aria Online (Natural)",
      voiceURI: "aria",
    } as SpeechSynthesisVoice,
  ]);

  if (withRecognition) {
    Object.defineProperty(window, "SpeechRecognition", {
      value: MockSpeechRecognition,
      configurable: true,
      writable: true,
    });
  } else {
    Reflect.deleteProperty(window, "SpeechRecognition");
    Reflect.deleteProperty(window, "webkitSpeechRecognition");
  }

  Object.defineProperty(window, "speechSynthesis", {
    value: {
      speak: speakMock,
      cancel: cancelMock,
      resume: resumeMock,
      getVoices: getVoicesMock,
      speaking: false,
      paused: false,
      pending: false,
    },
    configurable: true,
    writable: true,
  });

  Object.defineProperty(window, "SpeechSynthesisUtterance", {
    value: MockSpeechSynthesisUtterance,
    configurable: true,
    writable: true,
  });
}

function getLiveTriggerButton(): HTMLElement {
  return screen.getByRole("button", { name: /live/i });
}

function getMicButton(): HTMLElement {
  return screen.getByRole("button", { name: /voice input/i });
}

function getMessageInput(): HTMLInputElement {
  return screen.getByLabelText("Message SmartCampus AI") as HTMLInputElement;
}

describe("AiAssistantModal voice & Gemini Live flows", () => {
  beforeEach(() => {
    installSpeechMocks(true);

    Object.defineProperty(window, "matchMedia", {
      value: vi.fn((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
      configurable: true,
      writable: true,
    });

    Object.defineProperty(navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn().mockRejectedValue(new Error("No mic in jsdom")),
      },
      configurable: true,
      writable: true,
    });

    sendAiAssistantMessageMock.mockResolvedValue({
      ok: true,
      data: {
        reply: "Your next class is Algorithms at 10 AM.",
        action: { kind: "none", executed: false, summary: "" },
        warningLevel: "none",
        warningMessage: null,
      },
    });
    synthesizeAiSpeechMock.mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    MockSpeechRecognition.instances = [];
    restoreDescriptor(window, "SpeechRecognition", originalDescriptors.SpeechRecognition);
    restoreDescriptor(
      window,
      "webkitSpeechRecognition",
      originalDescriptors.webkitSpeechRecognition,
    );
    restoreDescriptor(window, "speechSynthesis", originalDescriptors.speechSynthesis);
    restoreDescriptor(
      window,
      "SpeechSynthesisUtterance",
      originalDescriptors.SpeechSynthesisUtterance,
    );
    restoreDescriptor(window, "matchMedia", originalDescriptors.matchMedia);
    restoreDescriptor(navigator, "mediaDevices", originalDescriptors.mediaDevices);
  });

  it("renders the Live button in the header and Mic voice-to-text button in the composer", () => {
    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(getLiveTriggerButton()).toBeTruthy();
    expect(getMicButton()).toBeTruthy();
    expect(getMessageInput()).toBeTruthy();
  });

  it("toggles voice-to-text dictation, preserves pre-typed text, and stops cleanly on second click", () => {
    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    const input = getMessageInput();
    fireEvent.change(input, { target: { value: "Summarize" } });

    const micBtn = getMicButton();
    fireEvent.click(micBtn);

    expect(micBtn.getAttribute("aria-pressed")).toBe("true");
    const recognition = MockSpeechRecognition.instances[0];
    expect(recognition).toBeDefined();
    expect(recognition?.start).toHaveBeenCalledTimes(1);

    act(() => {
      recognition?.emitTranscript("my upcoming", false);
    });
    expect(input.value).toContain("Summarize");
    expect(input.value).toContain("my upcoming");

    act(() => {
      recognition?.emitTranscript("my upcoming assignments", true);
    });
    expect(input.value).toContain("Summarize");
    expect(input.value).toContain("my upcoming assignments");

    fireEvent.click(micBtn);
    expect(micBtn.getAttribute("aria-pressed")).toBe("false");
    expect(recognition?.stop).toHaveBeenCalledTimes(1);
  });

  it("opens Gemini Live overlay with Mute, Speaker, Captions, and End controls", async () => {
    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    fireEvent.click(getLiveTriggerButton());

    await waitFor(() => {
      expect(screen.getByText("LIVE")).toBeTruthy();
    });

    expect(screen.getByRole("region", { name: /campusarc ai live pod/i })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /mute microphone/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /mute ai voice/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /live captions/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /open chat window/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /end live session/i })).toBeTruthy();
  });

  it("handles unsupported SpeechRecognition in Live mode cleanly without crashing", async () => {
    installSpeechMocks(false);

    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    fireEvent.click(getLiveTriggerButton());

    await waitFor(() => {
      expect(screen.getByText("Unavailable")).toBeTruthy();
    });
    expect(screen.getByRole("alert").textContent).toMatch(/web speech/i);
    expect(screen.getByRole("button", { name: /end live session/i })).toBeTruthy();
  });

  it("returns from Live mode to text chat cleanly while keeping existing and new turns intact", async () => {
    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    // Send a text chat turn first
    const input = getMessageInput();
    fireEvent.change(input, { target: { value: "Hello SmartCampus" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByText("Hello SmartCampus")).toBeTruthy();
      expect(screen.getByText("Your next class is Algorithms at 10 AM.")).toBeTruthy();
    });

    // Open Live overlay and complete a spoken turn
    sendAiAssistantMessageMock.mockResolvedValueOnce({
      ok: true,
      data: {
        reply: "You have one lab due Friday.",
        action: { kind: "none", executed: false, summary: "" },
        warningLevel: "none",
        warningMessage: null,
      },
    });

    fireEvent.click(getLiveTriggerButton());

    await waitFor(() => {
      expect(MockSpeechRecognition.instances.length).toBeGreaterThan(0);
    });

    const liveRecognition =
      MockSpeechRecognition.instances[MockSpeechRecognition.instances.length - 1];
    act(() => {
      liveRecognition?.emitTranscript("Any labs due soon?", true);
    });

    await waitFor(() => {
      expect(sendAiAssistantMessageMock).toHaveBeenCalledTimes(2);
    });

    // End Live session and verify both turns remain in text chat
    const endButtons = screen.getAllByRole("button", { name: /end live/i });
    fireEvent.click(endButtons[0]!);

    await waitFor(() => {
      expect(getMessageInput()).toBeTruthy();
    });
    expect(screen.getByText("Hello SmartCampus")).toBeTruthy();
    expect(screen.getByText("Your next class is Algorithms at 10 AM.")).toBeTruthy();
    expect(screen.getByText("Any labs due soon?")).toBeTruthy();
    expect(screen.getByText("You have one lab due Friday.")).toBeTruthy();
  });

  it("disables input, mic, and Live trigger safely when quota returns RATE_LIMITED", async () => {
    sendAiAssistantMessageMock.mockResolvedValueOnce({
      ok: false,
      error: {
        code: "RATE_LIMITED",
        message: "Daily AI limit reached (100%). Try again tomorrow.",
      },
    });

    render(<AiAssistantModal open onOpenChange={vi.fn()} mode="general" />);

    const input = getMessageInput();
    fireEvent.change(input, { target: { value: "Draft an assignment" } });
    fireEvent.submit(input.closest("form")!);

    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("Daily AI limit reached (100%)");
    });

    expect(getMessageInput().disabled).toBe(true);
    expect((getMicButton() as HTMLButtonElement).disabled).toBe(true);
    expect((getLiveTriggerButton() as HTMLButtonElement).disabled).toBe(true);
  });
});
