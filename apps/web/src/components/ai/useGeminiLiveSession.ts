"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AiAssistantActionOutcome, AiChatWarningLevel } from "@smartcampus/contracts";
import { sendAiAssistantMessage, synthesizeAiSpeech } from "../../lib/api";
import {
  getSpeechRecognitionConstructor,
  getSpeechRecognitionErrorMessage,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  pickPreferredVoice,
  toSpokenText,
  type SpeechRecognitionErrorEvent,
  type SpeechRecognitionInstance,
  type SpeechRecognitionResultEvent,
} from "./speech-utils";

export type LiveSessionState =
  | "idle"
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "paused"
  | "error"
  | "unsupported";

export type LiveWaveformBands = readonly [number, number, number, number, number];

export interface LiveSessionTurnMeta {
  readonly action: AiAssistantActionOutcome;
  readonly warningLevel: AiChatWarningLevel;
  readonly warningMessage: string | null;
}

export interface UseGeminiLiveSessionOptions {
  readonly mode: "general" | "assignment_builder";
  readonly classId?: string;
  readonly getHistory: () => Array<{ role: "user" | "assistant"; content: string }>;
  readonly onTurn: (
    userText: string,
    assistantText: string,
    meta: LiveSessionTurnMeta,
  ) => void;
  readonly onRateLimited: (message: string) => void;
}

export interface UseGeminiLiveSessionResult {
  readonly state: LiveSessionState;
  readonly muted: boolean;
  readonly speakerEnabled: boolean;
  readonly captionsEnabled: boolean;
  readonly level: number;
  readonly bands: LiveWaveformBands;
  readonly liveUserTranscript: string;
  readonly liveAiText: string;
  readonly error: string | null;
  readonly supported: boolean;
  readonly start: () => void;
  readonly stop: () => void;
  readonly toggleMute: () => void;
  readonly toggleSpeaker: () => void;
  readonly toggleCaptions: () => void;
  readonly interruptAndListen: () => void;
  readonly submitTypedUtterance: (text: string) => void;
}

interface AudioContextWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
}

const ZERO_BANDS: LiveWaveformBands = [0, 0, 0, 0, 0];
const METER_INTERVAL_MS = 34;
const UNSUPPORTED_MESSAGE =
  "Live voice requires Web Speech API support (try Chrome, Edge, or Safari). You can still type prompts below.";

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const win = window as AudioContextWindow;
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

export function useGeminiLiveSession(
  options: UseGeminiLiveSessionOptions,
): UseGeminiLiveSessionResult {
  const { mode, classId, getHistory, onTurn, onRateLimited } = options;

  const [state, setState] = useState<LiveSessionState>("idle");
  const [muted, setMuted] = useState(false);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(true);
  const [level, setLevel] = useState(0);
  const [bands, setBands] = useState<LiveWaveformBands>(ZERO_BANDS);
  const [liveUserTranscript, setLiveUserTranscript] = useState("");
  const [liveAiText, setLiveAiText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);

  // Latest-value refs so async loops never close over stale props/state
  const modeRef = useRef(mode);
  const classIdRef = useRef(classId);
  const getHistoryRef = useRef(getHistory);
  const onTurnRef = useRef(onTurn);
  const onRateLimitedRef = useRef(onRateLimited);

  const mountedRef = useRef(true);
  const activeRef = useRef(false);
  const stateRef = useRef<LiveSessionState>("idle");
  const mutedRef = useRef(false);
  const speakerEnabledRef = useRef(true);
  const hiddenPausedRef = useRef(false);

  // Generation counters prevent stale async completions after stop() or barge-in
  const sessionGenRef = useRef(0);
  const requestSeqRef = useRef(0);
  const restartAttemptsRef = useRef(0);

  // Browser media & timer resources
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const hasRealMicAnalyserRef = useRef(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const speechKeepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Smoothed meter values for silky GPU animations
  const smoothedLevelRef = useRef(0);
  const smoothedBandsRef = useRef<[number, number, number, number, number]>([0, 0, 0, 0, 0]);
  const lastMeterEmitRef = useRef(0);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    classIdRef.current = classId;
  }, [classId]);
  useEffect(() => {
    getHistoryRef.current = getHistory;
  }, [getHistory]);
  useEffect(() => {
    onTurnRef.current = onTurn;
  }, [onTurn]);
  useEffect(() => {
    onRateLimitedRef.current = onRateLimited;
  }, [onRateLimited]);

  const setLiveState = useCallback((next: LiveSessionState) => {
    stateRef.current = next;
    if (mountedRef.current) {
      setState(next);
    }
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
    return id;
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      clearTimeout(id);
    }
    timersRef.current.clear();
    if (speechKeepAliveRef.current !== null) {
      clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
  }, []);

  const cancelRaf = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const detachAndStopRecognition = useCallback((abort: boolean) => {
    const instance = recognitionRef.current;
    recognitionRef.current = null;
    if (!instance) return;
    instance.onstart = null;
    instance.onresult = null;
    instance.onerror = null;
    instance.onend = null;
    try {
      if (abort) {
        instance.abort();
      } else {
        instance.stop();
      }
    } catch {
      // Ignore browser state errors during recognition teardown
    }
  }, []);

  const cancelSpeech = useCallback(() => {
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    const audioEl = audioElRef.current;
    audioElRef.current = null;
    if (audioEl) {
      audioEl.onended = null;
      audioEl.onerror = null;
      try {
        audioEl.pause();
        audioEl.removeAttribute("src");
        audioEl.load();
      } catch {
        // Ignore media element teardown errors
      }
    }
    if (audioUrlRef.current) {
      try {
        URL.revokeObjectURL(audioUrlRef.current);
      } catch {
        // Ignore revoke errors
      }
      audioUrlRef.current = null;
    }
    if (speechKeepAliveRef.current !== null) {
      clearInterval(speechKeepAliveRef.current);
      speechKeepAliveRef.current = null;
    }
    const utt = utteranceRef.current;
    utteranceRef.current = null;
    if (utt) {
      utt.onstart = null;
      utt.onend = null;
      utt.onerror = null;
    }
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore synthesis cancel errors
      }
    }
  }, []);

  const teardownAudioGraph = useCallback(() => {
    hasRealMicAnalyserRef.current = false;
    analyserRef.current = null;
    freqDataRef.current = null;

    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
    }

    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => {
        // Ignore close errors during teardown
      });
    }
  }, []);

  const startMeterLoop = useCallback(
    (gen: number) => {
      cancelRaf();
      lastMeterEmitRef.current = 0;

      const tick = (now: number) => {
        if (!mountedRef.current || !activeRef.current || gen !== sessionGenRef.current) {
          rafRef.current = null;
          return;
        }

        const currentState = stateRef.current;
        const t = now * 0.001;
        let targetLevel = 0.04;
        let b0 = 0.05;
        let b1 = 0.05;
        let b2 = 0.05;
        let b3 = 0.05;
        let b4 = 0.05;

        const analyser = analyserRef.current;
        const freqData = freqDataRef.current;

        if (
          currentState === "listening" &&
          hasRealMicAnalyserRef.current &&
          analyser &&
          freqData &&
          !mutedRef.current
        ) {
          analyser.getByteFrequencyData(freqData);
          const len = freqData.length;
          // Focus on voice-energy frequency bins for balanced 5-band bars
          const sliceSize = Math.max(1, Math.floor((len * 0.72) / 5));
          const rawBands: [number, number, number, number, number] = [0, 0, 0, 0, 0];
          let peak = 0;
          let sumSq = 0;

          for (let bandIdx = 0; bandIdx < 5; bandIdx += 1) {
            const start = Math.min(len - 1, bandIdx * sliceSize + 1);
            const end = Math.min(len, start + sliceSize);
            let sum = 0;
            let count = 0;
            for (let i = start; i < end; i += 1) {
              const sample = (freqData[i] ?? 0) / 255;
              sum += sample;
              count += 1;
              if (sample > peak) peak = sample;
              sumSq += sample * sample;
            }
            const avg = count > 0 ? sum / count : 0;
            rawBands[bandIdx] = clamp01(Math.pow(avg * 1.35, 0.75));
          }

          const rms = Math.sqrt(sumSq / Math.max(1, sliceSize * 5));
          const ambientFloor = 0.06 + Math.sin(t * 2.2) * 0.025;
          targetLevel = clamp01(Math.max(ambientFloor, peak * 0.55 + rms * 0.85));
          [b0, b1, b2, b3, b4] = rawBands;
          b0 = Math.max(0.08, b0);
          b1 = Math.max(0.08, b1);
          b2 = Math.max(0.1, b2);
          b3 = Math.max(0.08, b3);
          b4 = Math.max(0.08, b4);
        } else if (currentState === "speaking") {
          const cadence = 0.5 + 0.5 * Math.sin(t * 5.2) * Math.cos(t * 2.1);
          targetLevel = clamp01(0.32 + cadence * 0.52);
          b0 = clamp01(0.24 + 0.36 * Math.abs(Math.sin(t * 6.4)));
          b1 = clamp01(0.36 + 0.46 * Math.abs(Math.sin(t * 7.8 + 0.8)));
          b2 = clamp01(0.45 + 0.5 * Math.abs(Math.sin(t * 6.9 + 1.6)));
          b3 = clamp01(0.34 + 0.44 * Math.abs(Math.sin(t * 8.1 + 2.4)));
          b4 = clamp01(0.22 + 0.34 * Math.abs(Math.sin(t * 5.9 + 3.1)));
        } else if (currentState === "thinking" || currentState === "connecting") {
          targetLevel = clamp01(0.22 + 0.14 * Math.sin(t * 3.4));
          b0 = clamp01(0.2 + 0.22 * (0.5 + 0.5 * Math.sin(t * 4.2)));
          b1 = clamp01(0.2 + 0.26 * (0.5 + 0.5 * Math.sin(t * 4.2 - 0.65)));
          b2 = clamp01(0.22 + 0.3 * (0.5 + 0.5 * Math.sin(t * 4.2 - 1.3)));
          b3 = clamp01(0.2 + 0.26 * (0.5 + 0.5 * Math.sin(t * 4.2 - 1.95)));
          b4 = clamp01(0.2 + 0.22 * (0.5 + 0.5 * Math.sin(t * 4.2 - 2.6)));
        } else if (currentState === "listening") {
          // Graceful fallback pulse when getUserMedia is unavailable or denied
          const breath = 0.5 + 0.5 * Math.sin(t * 2.6);
          targetLevel = clamp01(0.14 + breath * 0.2);
          b0 = clamp01(0.12 + 0.18 * (0.5 + 0.5 * Math.sin(t * 3.1)));
          b1 = clamp01(0.16 + 0.22 * (0.5 + 0.5 * Math.sin(t * 3.5 + 0.7)));
          b2 = clamp01(0.2 + 0.28 * (0.5 + 0.5 * Math.sin(t * 2.9 + 1.4)));
          b3 = clamp01(0.16 + 0.22 * (0.5 + 0.5 * Math.sin(t * 3.3 + 2.1)));
          b4 = clamp01(0.12 + 0.18 * (0.5 + 0.5 * Math.sin(t * 2.7 + 2.8)));
        }

        const lerp = 0.26;
        const nextLevel = smoothedLevelRef.current + (targetLevel - smoothedLevelRef.current) * lerp;
        smoothedLevelRef.current = nextLevel;

        const prevBands = smoothedBandsRef.current;
        prevBands[0] += (b0 - prevBands[0]) * lerp;
        prevBands[1] += (b1 - prevBands[1]) * lerp;
        prevBands[2] += (b2 - prevBands[2]) * lerp;
        prevBands[3] += (b3 - prevBands[3]) * lerp;
        prevBands[4] += (b4 - prevBands[4]) * lerp;

        if (now - lastMeterEmitRef.current >= METER_INTERVAL_MS) {
          lastMeterEmitRef.current = now;
          setLevel(nextLevel);
          setBands([prevBands[0], prevBands[1], prevBands[2], prevBands[3], prevBands[4]]);
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [cancelRaf],
  );

  const ensureAudioMeter = useCallback(async (gen: number): Promise<void> => {
    if (hasRealMicAnalyserRef.current && audioCtxRef.current?.state === "running") {
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      hasRealMicAnalyserRef.current = false;
      return;
    }

    const AudioCtxCtor = getAudioContextConstructor();
    if (!AudioCtxCtor) {
      hasRealMicAnalyserRef.current = false;
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (!mountedRef.current || !activeRef.current || gen !== sessionGenRef.current) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore
          }
        }
        return;
      }

      const ctx = new AudioCtxCtor();
      if (ctx.state === "suspended") {
        await ctx.resume().catch(() => {
          // Keep going gracefully if resume fails
        });
      }

      if (!mountedRef.current || !activeRef.current || gen !== sessionGenRef.current) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // Ignore
          }
        }
        if (ctx.state !== "closed") {
          void ctx.close().catch(() => {});
        }
        return;
      }

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      freqDataRef.current = new Uint8Array(analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>;
      hasRealMicAnalyserRef.current = true;
    } catch {
      // Silently fall back to simulated smooth pulse when mic analyser is denied/unavailable
      hasRealMicAnalyserRef.current = false;
    }
  }, []);

  // Forward ref to break the listen -> process -> speak -> listen cycle cleanly
  const startListeningRef = useRef<(gen: number) => void>(() => {});

  const resumeAfterSpeech = useCallback(
    (gen: number, reqId: number) => {
      if (
        !mountedRef.current ||
        !activeRef.current ||
        gen !== sessionGenRef.current ||
        reqId !== requestSeqRef.current
      ) {
        return;
      }
      if (mutedRef.current) {
        setLiveState("paused");
        return;
      }
      if (!getSpeechRecognitionConstructor()) {
        setLiveState("unsupported");
        return;
      }
      scheduleTimer(() => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          reqId !== requestSeqRef.current
        ) {
          return;
        }
        if (mutedRef.current) {
          setLiveState("paused");
          return;
        }
        startListeningRef.current(gen);
      }, 220);
    },
    [scheduleTimer, setLiveState],
  );

  const speakWithBrowserFallback = useCallback(
    (spoken: string, gen: number, reqId: number) => {
      if (!isSpeechSynthesisSupported()) {
        resumeAfterSpeech(gen, reqId);
        return;
      }

      const utterance = new window.SpeechSynthesisUtterance(spoken);
      const preferredVoice = pickPreferredVoice();
      if (preferredVoice) {
        utterance.voice = preferredVoice;
        utterance.lang = preferredVoice.lang;
      }
      utterance.rate = 1;
      utterance.pitch = 1;

      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (speechKeepAliveRef.current !== null) {
          clearInterval(speechKeepAliveRef.current);
          speechKeepAliveRef.current = null;
        }
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
        }
        resumeAfterSpeech(gen, reqId);
      };

      utterance.onstart = () => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          reqId !== requestSeqRef.current
        ) {
          cancelSpeech();
          return;
        }
        setLiveState("speaking");
      };

      utterance.onend = () => {
        finish();
      };

      utterance.onerror = () => {
        finish();
      };

      utteranceRef.current = utterance;
      setLiveState("speaking");

      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        finish();
        return;
      }

      // Guard against browser engines silently stalling long speech utterances
      speechKeepAliveRef.current = setInterval(() => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          reqId !== requestSeqRef.current ||
          utteranceRef.current !== utterance
        ) {
          if (speechKeepAliveRef.current !== null) {
            clearInterval(speechKeepAliveRef.current);
            speechKeepAliveRef.current = null;
          }
          return;
        }
        try {
          if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
            window.speechSynthesis.resume();
          }
        } catch {
          // Ignore keepalive errors
        }
      }, 10_000);

      const safetyTimeoutMs = Math.max(12_000, Math.min(90_000, spoken.length * 140));
      scheduleTimer(() => {
        if (!settled && utteranceRef.current === utterance) {
          cancelSpeech();
          finish();
        }
      }, safetyTimeoutMs);
    },
    [cancelSpeech, resumeAfterSpeech, scheduleTimer, setLiveState],
  );

  const speakReply = useCallback(
    (rawReply: string, gen: number, reqId: number) => {
      cancelSpeech();

      if (!speakerEnabledRef.current) {
        resumeAfterSpeech(gen, reqId);
        return;
      }

      const spoken = toSpokenText(rawReply);
      if (!spoken) {
        resumeAfterSpeech(gen, reqId);
        return;
      }

      // Prefer smooth, human-like Groq Orpheus neural voice (zero extra server RAM),
      // falling back seamlessly to browser SpeechSynthesis if unavailable.
      if (typeof Audio !== "undefined" && typeof URL?.createObjectURL === "function") {
        const controller = new AbortController();
        ttsAbortRef.current = controller;
        setLiveState("speaking");

        void synthesizeAiSpeech(spoken, { voice: "autumn", signal: controller.signal }).then(
          (blob) => {
            if (ttsAbortRef.current === controller) {
              ttsAbortRef.current = null;
            }
            if (
              controller.signal.aborted ||
              !mountedRef.current ||
              !activeRef.current ||
              gen !== sessionGenRef.current ||
              reqId !== requestSeqRef.current ||
              !speakerEnabledRef.current
            ) {
              return;
            }
            if (!blob) {
              speakWithBrowserFallback(spoken, gen, reqId);
              return;
            }

            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            audioUrlRef.current = url;
            audioElRef.current = audio;

            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (audioElRef.current === audio) {
                audioElRef.current = null;
              }
              if (audioUrlRef.current === url) {
                try {
                  URL.revokeObjectURL(url);
                } catch {
                  // Ignore revoke errors
                }
                audioUrlRef.current = null;
              }
              resumeAfterSpeech(gen, reqId);
            };

            audio.onended = finish;
            audio.onerror = () => {
              if (settled) return;
              settled = true;
              cancelSpeech();
              speakWithBrowserFallback(spoken, gen, reqId);
            };

            void audio.play().catch(() => {
              if (settled) return;
              settled = true;
              cancelSpeech();
              speakWithBrowserFallback(spoken, gen, reqId);
            });
          },
        );
        return;
      }

      speakWithBrowserFallback(spoken, gen, reqId);
    },
    [cancelSpeech, resumeAfterSpeech, setLiveState, speakWithBrowserFallback],
  );

  const processUtterance = useCallback(
    async (rawText: string, gen: number) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        if (activeRef.current && gen === sessionGenRef.current && !mutedRef.current) {
          startListeningRef.current(gen);
        }
        return;
      }

      detachAndStopRecognition(true);
      cancelSpeech();
      clearAllTimers();

      const reqId = requestSeqRef.current + 1;
      requestSeqRef.current = reqId;

      if (mountedRef.current) {
        setLiveUserTranscript(trimmed);
        setError(null);
      }
      setLiveState("thinking");

      const history = getHistoryRef.current().slice(-8);
      const res = await sendAiAssistantMessage({
        message: trimmed,
        mode: modeRef.current,
        voiceMode: true,
        ...(classIdRef.current ? { classId: classIdRef.current } : {}),
        history,
      });

      if (
        !mountedRef.current ||
        !activeRef.current ||
        gen !== sessionGenRef.current ||
        reqId !== requestSeqRef.current
      ) {
        return;
      }

      if (!res.ok) {
        if (res.error.code === "RATE_LIMITED") {
          onRateLimitedRef.current(res.error.message);
          setError(res.error.message);
          setLiveState("paused");
          return;
        }
        setError(res.error.message);
        setLiveState("error");
        return;
      }

      setLiveAiText(res.data.reply);
      onTurnRef.current(trimmed, res.data.reply, {
        action: res.data.action,
        warningLevel: res.data.warningLevel,
        warningMessage: res.data.warningMessage,
      });

      if (res.data.action.executed && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("sc-workspace-refresh"));
      }

      speakReply(res.data.reply, gen, reqId);
    },
    [cancelSpeech, clearAllTimers, detachAndStopRecognition, setLiveState, speakReply],
  );

  const startListening = useCallback(
    (gen: number) => {
      if (!mountedRef.current || !activeRef.current || gen !== sessionGenRef.current) return;

      detachAndStopRecognition(true);

      if (mutedRef.current) {
        setLiveState("paused");
        return;
      }

      const RecognitionCtor = getSpeechRecognitionConstructor();
      if (!RecognitionCtor) {
        setError(UNSUPPORTED_MESSAGE);
        setLiveState("unsupported");
        return;
      }

      let recognition: SpeechRecognitionInstance;
      try {
        recognition = new RecognitionCtor();
      } catch {
        setError("Could not start live listening. Please try again.");
        setLiveState("error");
        return;
      }

      recognition.lang =
        typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      let turnSubmitted = false;

      recognition.onstart = () => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          recognitionRef.current !== recognition
        ) {
          return;
        }
        restartAttemptsRef.current = 0;
        setError(null);
        setLiveState("listening");
      };

      recognition.onresult = (event: SpeechRecognitionResultEvent) => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          recognitionRef.current !== recognition ||
          turnSubmitted
        ) {
          return;
        }

        let finalText = "";
        let interimText = "";

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result) continue;
          const alternative = result[0];
          if (!alternative?.transcript) continue;
          if (result.isFinal) {
            finalText += alternative.transcript;
          } else {
            interimText += alternative.transcript;
          }
        }

        const combined = `${finalText}${interimText}`.trim();
        if (combined) {
          setLiveUserTranscript(combined);
        }

        const trimmedFinal = finalText.trim();
        if (trimmedFinal) {
          turnSubmitted = true;
          void processUtterance(trimmedFinal, gen);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          recognitionRef.current !== recognition ||
          turnSubmitted
        ) {
          return;
        }

        if (event.error === "aborted") return;

        if (event.error === "no-speech") {
          scheduleTimer(() => {
            if (
              mountedRef.current &&
              activeRef.current &&
              gen === sessionGenRef.current &&
              !mutedRef.current &&
              stateRef.current === "listening"
            ) {
              startListeningRef.current(gen);
            }
          }, 220);
          return;
        }

        if (
          event.error === "not-allowed" ||
          event.error === "service-not-allowed" ||
          event.error === "audio-capture"
        ) {
          const msg = getSpeechRecognitionErrorMessage(event.error);
          setError(msg);
          setLiveState("error");
          return;
        }

        const attempts = restartAttemptsRef.current + 1;
        restartAttemptsRef.current = attempts;
        if (attempts <= 2) {
          scheduleTimer(() => {
            if (
              mountedRef.current &&
              activeRef.current &&
              gen === sessionGenRef.current &&
              !mutedRef.current &&
              stateRef.current === "listening"
            ) {
              startListeningRef.current(gen);
            }
          }, attempts * 450);
          return;
        }

        setError(getSpeechRecognitionErrorMessage(event.error));
        setLiveState("error");
      };

      recognition.onend = () => {
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
        if (
          !mountedRef.current ||
          !activeRef.current ||
          gen !== sessionGenRef.current ||
          turnSubmitted ||
          mutedRef.current ||
          stateRef.current !== "listening"
        ) {
          return;
        }
        scheduleTimer(() => {
          if (
            mountedRef.current &&
            activeRef.current &&
            gen === sessionGenRef.current &&
            !mutedRef.current &&
            stateRef.current === "listening"
          ) {
            startListeningRef.current(gen);
          }
        }, 180);
      };

      recognitionRef.current = recognition;
      setLiveState("listening");

      try {
        recognition.start();
      } catch {
        recognitionRef.current = null;
        setError("Could not start live listening. Tap the orb to try again.");
        setLiveState("error");
      }
    },
    [detachAndStopRecognition, processUtterance, scheduleTimer, setLiveState],
  );

  useEffect(() => {
    startListeningRef.current = startListening;
  }, [startListening]);

  const stop = useCallback(() => {
    sessionGenRef.current += 1;
    requestSeqRef.current += 1;
    activeRef.current = false;
    hiddenPausedRef.current = false;
    mutedRef.current = false;
    restartAttemptsRef.current = 0;

    clearAllTimers();
    cancelRaf();
    detachAndStopRecognition(true);
    cancelSpeech();
    teardownAudioGraph();

    smoothedLevelRef.current = 0;
    smoothedBandsRef.current = [0, 0, 0, 0, 0];

    if (mountedRef.current) {
      setMuted(false);
      setLevel(0);
      setBands(ZERO_BANDS);
      setLiveUserTranscript("");
      setLiveAiText("");
      setError(null);
      setState("idle");
    }
    stateRef.current = "idle";
  }, [cancelRaf, cancelSpeech, clearAllTimers, detachAndStopRecognition, teardownAudioGraph]);

  const start = useCallback(() => {
    if (activeRef.current) return;

    const gen = sessionGenRef.current + 1;
    sessionGenRef.current = gen;
    requestSeqRef.current += 1;
    activeRef.current = true;
    hiddenPausedRef.current = false;
    mutedRef.current = false;
    restartAttemptsRef.current = 0;

    if (mountedRef.current) {
      setMuted(false);
      setError(null);
      setLiveUserTranscript("");
      setLiveAiText("");
    }

    startMeterLoop(gen);

    if (!isSpeechRecognitionSupported()) {
      if (mountedRef.current) {
        setSupported(false);
        setError(UNSUPPORTED_MESSAGE);
      }
      setLiveState("unsupported");
      return;
    }

    if (mountedRef.current) {
      setSupported(true);
    }
    setLiveState("connecting");

    void ensureAudioMeter(gen).then(() => {
      if (!mountedRef.current || !activeRef.current || gen !== sessionGenRef.current) return;
      if (mutedRef.current) {
        setLiveState("paused");
        return;
      }
      if (document.hidden) {
        hiddenPausedRef.current = true;
        setLiveState("paused");
        return;
      }
      startListeningRef.current(gen);
    });
  }, [ensureAudioMeter, setLiveState, startMeterLoop]);

  const toggleMute = useCallback(() => {
    if (!activeRef.current) return;
    const nextMuted = !mutedRef.current;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);

    if (nextMuted) {
      detachAndStopRecognition(true);
      if (stateRef.current === "listening" || stateRef.current === "connecting") {
        clearAllTimers();
        setLiveState("paused");
      }
      return;
    }

    if (stateRef.current === "paused" || stateRef.current === "error") {
      setError(null);
      startListeningRef.current(sessionGenRef.current);
    }
  }, [clearAllTimers, detachAndStopRecognition, setLiveState]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerEnabledRef.current;
    speakerEnabledRef.current = next;
    setSpeakerEnabled(next);

    if (!next && stateRef.current === "speaking") {
      requestSeqRef.current += 1;
      cancelSpeech();
      clearAllTimers();
      if (activeRef.current && !mutedRef.current) {
        startListeningRef.current(sessionGenRef.current);
      } else if (activeRef.current) {
        setLiveState("paused");
      }
    }
  }, [cancelSpeech, clearAllTimers, setLiveState]);

  const toggleCaptions = useCallback(() => {
    setCaptionsEnabled((prev) => !prev);
  }, []);

  const interruptAndListen = useCallback(() => {
    if (!activeRef.current) {
      start();
      return;
    }

    requestSeqRef.current += 1;
    clearAllTimers();
    cancelSpeech();
    detachAndStopRecognition(true);

    if (mutedRef.current) {
      mutedRef.current = false;
      setMuted(false);
    }
    setError(null);

    if (!isSpeechRecognitionSupported()) {
      setError(UNSUPPORTED_MESSAGE);
      setLiveState("unsupported");
      return;
    }

    startListeningRef.current(sessionGenRef.current);
  }, [cancelSpeech, clearAllTimers, detachAndStopRecognition, setLiveState, start]);

  const submitTypedUtterance = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      if (!activeRef.current) {
        const gen = sessionGenRef.current + 1;
        sessionGenRef.current = gen;
        activeRef.current = true;
        hiddenPausedRef.current = false;
        startMeterLoop(gen);
      }

      void processUtterance(trimmed, sessionGenRef.current);
    },
    [processUtterance, startMeterLoop],
  );

  // Hydrate browser capability flag client-side only (zero SSR hydration mismatch)
  useEffect(() => {
    mountedRef.current = true;
    setSupported(isSpeechRecognitionSupported());

    const handleVisibilityChange = () => {
      if (!activeRef.current) return;
      if (document.hidden) {
        clearAllTimers();
        detachAndStopRecognition(true);
        cancelSpeech();
        if (
          stateRef.current === "listening" ||
          stateRef.current === "speaking" ||
          stateRef.current === "connecting"
        ) {
          hiddenPausedRef.current = true;
          setLiveState("paused");
        }
      } else if (hiddenPausedRef.current) {
        hiddenPausedRef.current = false;
        if (!mutedRef.current && stateRef.current === "paused") {
          startListeningRef.current(sessionGenRef.current);
        }
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      mountedRef.current = false;
      sessionGenRef.current += 1;
      requestSeqRef.current += 1;
      activeRef.current = false;
      clearAllTimers();
      cancelRaf();
      detachAndStopRecognition(true);
      cancelSpeech();
      teardownAudioGraph();
    };
  }, [cancelRaf, cancelSpeech, clearAllTimers, detachAndStopRecognition, setLiveState, teardownAudioGraph]);

  return {
    state,
    muted,
    speakerEnabled,
    captionsEnabled,
    level,
    bands,
    liveUserTranscript,
    liveAiText,
    error,
    supported,
    start,
    stop,
    toggleMute,
    toggleSpeaker,
    toggleCaptions,
    interruptAndListen,
    submitTypedUtterance,
  };
}
