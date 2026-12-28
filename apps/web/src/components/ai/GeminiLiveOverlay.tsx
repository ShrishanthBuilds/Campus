"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import {
  AlertCircle,
  Captions,
  CaptionsOff,
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { LiveSessionState } from "./useGeminiLiveSession";

export interface GeminiLiveOverlayProps {
  readonly state: LiveSessionState;
  readonly muted: boolean;
  readonly speakerEnabled: boolean;
  readonly captionsEnabled: boolean;
  readonly level: number;
  readonly bands: readonly [number, number, number, number, number];
  readonly liveUserTranscript: string;
  readonly liveAiText: string;
  readonly error: string | null;
  readonly onToggleMute: () => void;
  readonly onToggleSpeaker: () => void;
  readonly onToggleCaptions: () => void;
  readonly onOrbTap: () => void;
  readonly onEnd: () => void;
}

type CssVarStyle = CSSProperties & Record<`--${string}`, string | number>;

const STATE_LABELS: Readonly<Record<LiveSessionState, string>> = {
  idle: "Ready",
  connecting: "Connecting…",
  listening: "Listening",
  thinking: "Thinking…",
  speaking: "Speaking",
  paused: "Paused",
  error: "Error",
  unsupported: "Unavailable",
};

const STATE_HINTS: Readonly<Record<LiveSessionState, string>> = {
  idle: "Tap orb to start speaking",
  connecting: "Warming up voice channel…",
  listening: "Speak naturally — I'm listening",
  thinking: "Thinking it through…",
  speaking: "Tap orb to interrupt",
  paused: "Tap orb to resume",
  error: "Tap orb to try again",
  unsupported: "Voice isn't supported in this browser",
};

const WAVE_WEIGHTS = [0.64, 0.86, 1.0, 0.86, 0.64] as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function getOrbAriaLabel(state: LiveSessionState, muted: boolean): string {
  switch (state) {
    case "speaking":
      return "Interrupt AI speech and listen";
    case "listening":
      return "Listening — tap to nudge listening";
    case "thinking":
      return "AI is thinking — tap to interrupt and listen";
    case "paused":
      return muted ? "Microphone muted — tap to resume" : "Tap orb to resume listening";
    case "connecting":
      return "Connecting Live voice session";
    case "error":
      return "Error occurred — tap orb to retry listening";
    case "unsupported":
      return "Live voice is unavailable in this browser";
    case "idle":
    default:
      return "Tap orb to start Live conversation";
  }
}

function getWaveScale(
  rawBand: number,
  index: number,
  state: LiveSessionState,
  level: number,
): number {
  const band = clamp01(rawBand);
  const weight = WAVE_WEIGHTS[index] ?? 0.7;

  if (state === "error" || state === "unsupported") {
    return 0.14;
  }
  if (state === "paused" || state === "idle") {
    return 0.16 + weight * 0.08;
  }
  if (state === "connecting") {
    return 0.2 + weight * 0.14;
  }
  if (state === "thinking") {
    return 0.24 + weight * 0.24 + level * 0.22;
  }

  // listening & speaking respond smoothly and expressively to live FFT bands
  const combined = Math.max(band, level * weight * 0.55);
  return Math.min(1, 0.16 + combined * 0.84);
}

export function GeminiLiveOverlay({
  state,
  muted,
  speakerEnabled,
  captionsEnabled,
  level,
  bands,
  liveUserTranscript,
  liveAiText,
  error,
  onToggleMute,
  onToggleSpeaker,
  onToggleCaptions,
  onOrbTap,
  onEnd,
}: GeminiLiveOverlayProps) {
  const captionsScrollRef = useRef<HTMLDivElement | null>(null);
  const clampedLevel = clamp01(level);

  const userText = liveUserTranscript.trim();
  const aiText = liveAiText.trim();
  const hasCaptions = userText.length > 0 || aiText.length > 0;

  const showAlert = Boolean(error) || state === "unsupported";
  const alertMessage =
    error ??
    (state === "unsupported"
      ? "Live voice requires a browser with Web Speech support (such as Chrome, Edge, or Safari). You can still type in chat."
      : null);

  useEffect(() => {
    const el = captionsScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [userText, aiText, captionsEnabled]);

  const orbStyle: CssVarStyle = {
    "--sc-live-level": clampedLevel.toFixed(3),
  };

  const orbAriaLabel = getOrbAriaLabel(state, muted);
  const stateLabel = STATE_LABELS[state];
  const hintText =
    state === "paused" && muted ? "Microphone muted — tap orb to resume" : STATE_HINTS[state];

  const renderOrbCenterIcon = () => {
    if (state === "error" || state === "unsupported") {
      return <AlertCircle className="sc-live-orb-icon" aria-hidden="true" />;
    }
    if (muted && (state === "paused" || state === "idle")) {
      return <MicOff className="sc-live-orb-icon" aria-hidden="true" />;
    }
    return <Sparkles className="sc-live-orb-icon sc-live-orb-icon--spark" aria-hidden="true" />;
  };

  return (
    <section
      className="sc-live-overlay"
      data-state={state}
      data-muted={muted ? "true" : "false"}
      aria-label="Gemini Live voice conversation"
      style={orbStyle}
    >
      {/* Ambient GPU-only aurora background layer (hidden in data-perf="low") */}
      <div className="sc-live-backdrop" aria-hidden="true">
        <span className="sc-live-backdrop__blob sc-live-backdrop__blob--a" />
        <span className="sc-live-backdrop__blob sc-live-backdrop__blob--b" />
      </div>

      {/* Top status bar */}
      <header className="sc-live-topbar">
        <div className="sc-live-status-group">
          <span className="sc-live-pill" data-state={state}>
            <span className="sc-live-pill__dot" aria-hidden="true" />
            <span>LIVE</span>
          </span>
          <span className="sc-live-state-label" aria-live="polite">
            {stateLabel}
          </span>
        </div>

        <button
          type="button"
          className="sc-live-end-top"
          onClick={onEnd}
          aria-label="End Live session"
        >
          <X size={16} strokeWidth={2.25} aria-hidden="true" />
          <span className="sc-live-end-top__text">End</span>
        </button>
      </header>

      {/* Centerpiece: clickable iridescent aurora orb + 5-bar waveform */}
      <div className="sc-live-stage">
        <div className="sc-live-orb-wrap">
          <button
            type="button"
            className="sc-live-orb-btn"
            data-state={state}
            onClick={onOrbTap}
            disabled={state === "unsupported"}
            aria-label={orbAriaLabel}
          >
            <span className="sc-live-orb-ring sc-live-orb-ring--outer" aria-hidden="true" />
            <span className="sc-live-orb-ring sc-live-orb-ring--mid" aria-hidden="true" />
            <span className="sc-live-orb-core" aria-hidden="true">
              <span className="sc-live-orb-swirl" />
              <span className="sc-live-orb-bloom" />
              <span className="sc-live-orb-sheen" />
              <span className="sc-live-orb-center">{renderOrbCenterIcon()}</span>
            </span>
          </button>
        </div>

        <div className="sc-live-waveform" data-state={state} aria-hidden="true">
          {bands.map((rawBand, idx) => {
            const scaleY = getWaveScale(rawBand, idx, state, clampedLevel);
            const barStyle: CssVarStyle = {
              transform: `scaleY(${scaleY.toFixed(3)})`,
            };
            return (
              <span
                key={idx}
                className="sc-live-wave-bar"
                data-band={idx}
                style={barStyle}
              />
            );
          })}
        </div>

        <p className="sc-live-hint" aria-live="polite">
          {hintText}
        </p>
      </div>

      {/* Optional error / unsupported banner */}
      {showAlert && alertMessage && (
        <div className="sc-live-alert" role="alert">
          <AlertCircle className="sc-live-alert__icon" size={16} aria-hidden="true" />
          <span className="sc-live-alert__text">{alertMessage}</span>
        </div>
      )}

      {/* Live captions card (zero layout jump) */}
      {captionsEnabled && (
        <div
          ref={captionsScrollRef}
          className="sc-live-captions max-h-32"
          role="log"
          aria-live="polite"
          aria-label="Live conversation captions"
        >
          {hasCaptions ? (
            <div className="sc-live-captions__list">
              {userText && (
                <div className="sc-live-caption-row sc-live-caption-row--user">
                  <span className="sc-live-caption-tag">You</span>
                  <p className="sc-live-caption-text">{userText}</p>
                </div>
              )}
              {aiText && (
                <div className="sc-live-caption-row sc-live-caption-row--ai">
                  <span className="sc-live-caption-tag sc-live-caption-tag--ai">AI</span>
                  <p className="sc-live-caption-text">{aiText}</p>
                </div>
              )}
            </div>
          ) : (
            <p className="sc-live-captions__empty">
              {state === "listening"
                ? "Your words and AI replies will appear here live…"
                : state === "connecting"
                  ? "Preparing live captions…"
                  : "Captions are on."}
            </p>
          )}
        </div>
      )}

      {/* Bottom tactile pill dock */}
      <nav className="sc-live-dock" aria-label="Live voice controls">
        <button
          type="button"
          className="sc-live-dock-btn min-h-12 min-w-12"
          data-active={muted ? "true" : "false"}
          data-variant="mute"
          aria-pressed={muted}
          aria-label={muted ? "Unmute microphone" : "Mute microphone"}
          onClick={onToggleMute}
        >
          {muted ? (
            <MicOff size={20} strokeWidth={2} aria-hidden="true" />
          ) : (
            <Mic size={20} strokeWidth={2} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          className="sc-live-dock-btn min-h-12 min-w-12"
          data-active={!speakerEnabled ? "true" : "false"}
          data-variant="speaker"
          aria-pressed={!speakerEnabled}
          aria-label={speakerEnabled ? "Mute AI voice" : "Unmute AI voice"}
          onClick={onToggleSpeaker}
        >
          {speakerEnabled ? (
            <Volume2 size={20} strokeWidth={2} aria-hidden="true" />
          ) : (
            <VolumeX size={20} strokeWidth={2} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          className="sc-live-dock-btn min-h-12 min-w-12"
          data-active={captionsEnabled ? "true" : "false"}
          data-variant="captions"
          aria-pressed={captionsEnabled}
          aria-label={captionsEnabled ? "Hide live captions" : "Show live captions"}
          onClick={onToggleCaptions}
        >
          {captionsEnabled ? (
            <Captions size={20} strokeWidth={2} aria-hidden="true" />
          ) : (
            <CaptionsOff size={20} strokeWidth={2} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          className="sc-live-dock-btn sc-live-dock-btn--end min-h-12 min-w-12"
          aria-label="End Live voice call"
          onClick={onEnd}
        >
          <PhoneOff size={20} strokeWidth={2.1} aria-hidden="true" />
        </button>
      </nav>
    </section>
  );
}
