export interface SpeechRecognitionAlternativeLike {
  readonly transcript: string;
  readonly confidence: number;
}

export interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly length: number;
  item(index: number): SpeechRecognitionAlternativeLike;
  readonly [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  readonly length: number;
  item(index: number): SpeechRecognitionResultLike;
  readonly [index: number]: SpeechRecognitionResultLike | undefined;
}

export interface SpeechRecognitionResultEvent extends Event {
  readonly resultIndex: number;
  readonly results: SpeechRecognitionResultListLike;
}

export interface SpeechRecognitionErrorEvent extends Event {
  readonly error: string;
  readonly message?: string;
}

export interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: ((event: Event) => void) | null;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: ((event: Event) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface SpeechRecognitionConstructor {
  new (): SpeechRecognitionInstance;
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

const MAX_SPOKEN_CHARS = 1400;

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") return null;
  const win = window as SpeechRecognitionWindow;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  if (typeof window === "undefined") return false;
  return "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance !== "undefined";
}

export function getSpeechRecognitionErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Allow microphone access in your browser settings and try again.";
    case "no-speech":
      return "No speech detected. Try speaking a bit closer to your microphone.";
    case "audio-capture":
      return "No microphone was found or it could not be accessed. Check your audio input device.";
    case "network":
      return "Voice recognition hit a network issue. Check your connection and try again.";
    case "language-not-supported":
      return "The selected speech recognition language isn't supported in this browser.";
    case "aborted":
      return "";
    default:
      return "Voice input ran into an issue. Please try again or type your message.";
  }
}

export function toSpokenText(raw: string): string {
  if (!raw) return "";

  let text = raw
    // Drop fenced code blocks so TTS never reads braces/syntax aloud
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/~~~[\s\S]*?~~~/g, " ")
    // Convert markdown images to their alt text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Convert markdown links to their readable label
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    // Remove raw URLs
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\bwww\.\S+/gi, "")
    // Strip inline code backticks while preserving the readable text
    .replace(/`([^`]+)`/g, "$1")
    .replace(/`/g, "")
    // Remove HTML tags
    .replace(/<[^>]+>/g, " ")
    // Strip horizontal rules
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, " ")
    // Strip headings and blockquotes
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    // Strip bullet and numbered list markers
    .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/gm, "")
    // Strip bold, italic, and strikethrough markers carefully (keep snake_case intact)
    .replace(/(\*\*\*|___)(.+?)\1/g, "$2")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/(^|[\s([{"'])\*(?!\s)([^*\n]+?)(?<!\s)\*(?=$|[\s.,!?;:)\]}"'])/g, "$1$2")
    .replace(/(^|[\s([{"'])_(?!\s)([^_\n]+?)(?<!\s)_(?=$|[\s.,!?;:)\]}"'])/g, "$1$2")
    .replace(/[*~]+/g, "")
    // Turn line breaks into clean natural pauses
    .replace(/([.!?])\s*\n+/g, "$1 ")
    .replace(/\n+/g, ". ")
    // Normalize whitespace and punctuation spacing
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .replace(/(\.\s*){2,}/g, ". ")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (text.length <= MAX_SPOKEN_CHARS) {
    return text;
  }

  const slice = text.slice(0, MAX_SPOKEN_CHARS);
  const sentenceEnd = Math.max(
    slice.lastIndexOf(". "),
    slice.lastIndexOf("! "),
    slice.lastIndexOf("? "),
  );
  if (sentenceEnd >= Math.floor(MAX_SPOKEN_CHARS * 0.65)) {
    return slice.slice(0, sentenceEnd + 1).trim();
  }

  const lastSpace = slice.lastIndexOf(" ");
  text = (lastSpace > 0 ? slice.slice(0, lastSpace) : slice).trim();
  return `${text.replace(/[,;:\s]+$/, "")}...`;
}

function scoreVoice(voice: SpeechSynthesisVoice): number {
  const lang = voice.lang.toLowerCase();
  const name = voice.name.toLowerCase();

  let score = 0;

  if (lang.startsWith("en")) {
    score += 100;
    if (lang === "en-us") score += 12;
    else if (lang === "en-gb") score += 10;
    else if (lang === "en-in") score += 8;
  }

  if (
    name.includes("natural") ||
    name.includes("neural") ||
    name.includes("enhanced") ||
    name.includes("premium") ||
    name.includes("online")
  ) {
    score += 35;
  }

  if (
    name.includes("aria") ||
    name.includes("ava") ||
    name.includes("jenny") ||
    name.includes("samantha") ||
    name.includes("serena") ||
    name.includes("libby") ||
    name.includes("google us english") ||
    name.includes("google uk english")
  ) {
    score += 20;
  }

  if (voice.localService) {
    score += 15;
  }

  if (voice.default) {
    score += 5;
  }

  return score;
}

export function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;

  let voices: SpeechSynthesisVoice[];
  try {
    voices = window.speechSynthesis.getVoices();
  } catch {
    return null;
  }

  if (voices.length === 0) return null;

  let best: SpeechSynthesisVoice | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const voice of voices) {
    const score = scoreVoice(voice);
    if (score > bestScore) {
      best = voice;
      bestScore = score;
    }
  }

  return best;
}
