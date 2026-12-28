import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getSpeechRecognitionConstructor,
  getSpeechRecognitionErrorMessage,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  pickPreferredVoice,
  toSpokenText,
  type SpeechRecognitionConstructor,
} from "./speech-utils";

function makeVoice(overrides: Partial<SpeechSynthesisVoice>): SpeechSynthesisVoice {
  return {
    default: false,
    lang: "en-US",
    localService: false,
    name: "Generic Voice",
    voiceURI: overrides.name ?? "Generic Voice",
    ...overrides,
  };
}

describe("speech-utils", () => {
  const originalSpeechRecognition = Object.getOwnPropertyDescriptor(window, "SpeechRecognition");
  const originalWebkitSpeechRecognition = Object.getOwnPropertyDescriptor(
    window,
    "webkitSpeechRecognition",
  );
  const originalSpeechSynthesis = Object.getOwnPropertyDescriptor(window, "speechSynthesis");
  const originalUtterance = Object.getOwnPropertyDescriptor(window, "SpeechSynthesisUtterance");

  function restoreProp(key: string, descriptor: PropertyDescriptor | undefined) {
    if (descriptor) {
      Object.defineProperty(window, key, descriptor);
    } else {
      Reflect.deleteProperty(window, key);
    }
  }

  beforeEach(() => {
    Reflect.deleteProperty(window, "SpeechRecognition");
    Reflect.deleteProperty(window, "webkitSpeechRecognition");
    Reflect.deleteProperty(window, "speechSynthesis");
    Reflect.deleteProperty(window, "SpeechSynthesisUtterance");
  });

  afterEach(() => {
    restoreProp("SpeechRecognition", originalSpeechRecognition);
    restoreProp("webkitSpeechRecognition", originalWebkitSpeechRecognition);
    restoreProp("speechSynthesis", originalSpeechSynthesis);
    restoreProp("SpeechSynthesisUtterance", originalUtterance);
    vi.restoreAllMocks();
  });

  describe("SpeechRecognition detection", () => {
    it("returns null and unsupported when neither constructor exists", () => {
      expect(getSpeechRecognitionConstructor()).toBeNull();
      expect(isSpeechRecognitionSupported()).toBe(false);
    });

    it("detects standard window.SpeechRecognition", () => {
      const StandardCtor = vi.fn() as unknown as SpeechRecognitionConstructor;
      Object.defineProperty(window, "SpeechRecognition", {
        value: StandardCtor,
        configurable: true,
        writable: true,
      });

      expect(getSpeechRecognitionConstructor()).toBe(StandardCtor);
      expect(isSpeechRecognitionSupported()).toBe(true);
    });

    it("falls back to window.webkitSpeechRecognition when standard is missing", () => {
      const WebkitCtor = vi.fn() as unknown as SpeechRecognitionConstructor;
      Object.defineProperty(window, "webkitSpeechRecognition", {
        value: WebkitCtor,
        configurable: true,
        writable: true,
      });

      expect(getSpeechRecognitionConstructor()).toBe(WebkitCtor);
      expect(isSpeechRecognitionSupported()).toBe(true);
    });

    it("prefers standard SpeechRecognition over webkitSpeechRecognition", () => {
      const StandardCtor = vi.fn() as unknown as SpeechRecognitionConstructor;
      const WebkitCtor = vi.fn() as unknown as SpeechRecognitionConstructor;
      Object.defineProperty(window, "SpeechRecognition", {
        value: StandardCtor,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, "webkitSpeechRecognition", {
        value: WebkitCtor,
        configurable: true,
        writable: true,
      });

      expect(getSpeechRecognitionConstructor()).toBe(StandardCtor);
    });
  });

  describe("isSpeechSynthesisSupported", () => {
    it("returns false when speechSynthesis or SpeechSynthesisUtterance is missing", () => {
      expect(isSpeechSynthesisSupported()).toBe(false);

      Object.defineProperty(window, "speechSynthesis", {
        value: { getVoices: () => [] },
        configurable: true,
        writable: true,
      });
      expect(isSpeechSynthesisSupported()).toBe(false);

      Reflect.deleteProperty(window, "speechSynthesis");
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class MockUtterance {},
        configurable: true,
        writable: true,
      });
      expect(isSpeechSynthesisSupported()).toBe(false);
    });

    it("returns true when both speechSynthesis and SpeechSynthesisUtterance exist", () => {
      Object.defineProperty(window, "speechSynthesis", {
        value: { getVoices: () => [] },
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class MockUtterance {},
        configurable: true,
        writable: true,
      });

      expect(isSpeechSynthesisSupported()).toBe(true);
    });
  });

  describe("getSpeechRecognitionErrorMessage", () => {
    it("returns friendly messages for known codes and empty string for aborted", () => {
      expect(getSpeechRecognitionErrorMessage("not-allowed")).toMatch(/permission/i);
      expect(getSpeechRecognitionErrorMessage("service-not-allowed")).toMatch(/permission/i);
      expect(getSpeechRecognitionErrorMessage("no-speech")).toMatch(/no speech/i);
      expect(getSpeechRecognitionErrorMessage("audio-capture")).toMatch(/microphone/i);
      expect(getSpeechRecognitionErrorMessage("network")).toMatch(/network/i);
      expect(getSpeechRecognitionErrorMessage("language-not-supported")).toMatch(/language/i);
      expect(getSpeechRecognitionErrorMessage("aborted")).toBe("");
      expect(getSpeechRecognitionErrorMessage("unknown-code")).toMatch(/try again/i);
    });
  });

  describe("toSpokenText", () => {
    it("returns empty string for empty input", () => {
      expect(toSpokenText("")).toBe("");
    });

    it("strips fenced code blocks, inline backticks, HTML tags, and horizontal rules", () => {
      const raw = [
        "Here is an example:",
        "```ts",
        "const x = { a: 1 };",
        "console.log(x);",
        "```",
        "~~~py",
        "print('hi')",
        "~~~",
        "---",
        "Call `run_task()` inside <strong>main</strong>.",
      ].join("\n");

      const spoken = toSpokenText(raw);
      expect(spoken).not.toContain("```");
      expect(spoken).not.toContain("~~~");
      expect(spoken).not.toContain("console.log");
      expect(spoken).not.toContain("print('hi')");
      expect(spoken).not.toContain("`");
      expect(spoken).not.toContain("<strong>");
      expect(spoken).not.toContain("---");
      expect(spoken).toContain("run_task()");
      expect(spoken).toContain("main");
    });

    it("keeps markdown link labels and image alt text while dropping raw URLs", () => {
      const raw =
        "Open [CampusArc Guide](https://example.com/guide) and ![logo](https://example.com/logo.png). Visit https://foo.bar/baz or www.example.org today.";

      const spoken = toSpokenText(raw);
      expect(spoken).toContain("CampusArc Guide");
      expect(spoken).toContain("logo");
      expect(spoken).not.toContain("https://");
      expect(spoken).not.toContain("www.example.org");
    });

    it("strips headings, blockquotes, list markers, and formatting while preserving snake_case", () => {
      const raw = [
        "# Study Plan",
        "> Focus on fundamentals",
        "- **Binary Trees** and *graphs*",
        "1. Review `user_profile_id` and snake_case_name",
        "~~old note~~ ***important*** __note__",
      ].join("\n");

      const spoken = toSpokenText(raw);
      expect(spoken).not.toMatch(/[#*>~]/);
      expect(spoken).toContain("Study Plan");
      expect(spoken).toContain("Focus on fundamentals");
      expect(spoken).toContain("Binary Trees and graphs");
      expect(spoken).toContain("user_profile_id");
      expect(spoken).toContain("snake_case_name");
      expect(spoken).toContain("old note important note");
    });

    it("caps very long responses cleanly around 1400 chars on a sentence boundary", () => {
      const sentence = "This is a clear spoken sentence for testing length caps. ";
      const longText = sentence.repeat(40);

      const spoken = toSpokenText(longText);
      expect(spoken.length).toBeLessThanOrEqual(1400);
      expect(spoken.endsWith(".")).toBe(true);
    });

    it("caps unbroken long text cleanly with ellipsis within 1400 chars", () => {
      const words = "word ".repeat(350).trim();
      const spoken = toSpokenText(words);
      expect(spoken.length).toBeLessThanOrEqual(1403);
      expect(spoken.endsWith("...")).toBe(true);
    });
  });

  describe("pickPreferredVoice", () => {
    it("returns null when speechSynthesis is unsupported", () => {
      expect(pickPreferredVoice()).toBeNull();
    });

    it("returns null when getVoices returns empty or throws", () => {
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class MockUtterance {},
        configurable: true,
        writable: true,
      });

      Object.defineProperty(window, "speechSynthesis", {
        value: { getVoices: () => [] },
        configurable: true,
        writable: true,
      });
      expect(pickPreferredVoice()).toBeNull();

      Object.defineProperty(window, "speechSynthesis", {
        value: {
          getVoices: () => {
            throw new Error("boom");
          },
        },
        configurable: true,
        writable: true,
      });
      expect(pickPreferredVoice()).toBeNull();
    });

    it("prefers natural local English voices over non-English or basic voices", () => {
      const french = makeVoice({ name: "Amélie Natural", lang: "fr-FR", localService: true });
      const basicEnglish = makeVoice({ name: "Desktop Bot", lang: "en-AU", localService: false });
      const naturalEnglish = makeVoice({
        name: "Microsoft Aria Online (Natural)",
        lang: "en-US",
        localService: true,
        default: true,
      });
      const remoteBritish = makeVoice({
        name: "Google UK English Female",
        lang: "en-GB",
        localService: false,
      });

      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class MockUtterance {},
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, "speechSynthesis", {
        value: { getVoices: () => [french, basicEnglish, remoteBritish, naturalEnglish] },
        configurable: true,
        writable: true,
      });

      expect(pickPreferredVoice()).toBe(naturalEnglish);
    });

    it("prefers en-US local voice when natural keywords are absent", () => {
      const enGb = makeVoice({ name: "Voice UK", lang: "en-GB", localService: false });
      const enUsLocal = makeVoice({ name: "Voice US", lang: "en-US", localService: true });

      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        value: class MockUtterance {},
        configurable: true,
        writable: true,
      });
      Object.defineProperty(window, "speechSynthesis", {
        value: { getVoices: () => [enGb, enUsLocal] },
        configurable: true,
        writable: true,
      });

      expect(pickPreferredVoice()).toBe(enUsLocal);
    });
  });
});
