"use client";

import type { CSSProperties } from "react";
import {
  AlertCircle,
  Captions,
  CaptionsOff,
  Maximize2,
  Mic,
  MicOff,
  PhoneOff,
  Sparkles,
  Volume2,
  VolumeX,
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
  readonly onExpand?: () => void;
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
  if (state === "error" || state === "unsupported") return 0.16;
  if (state === "paused" || state === "idle") return 0.18 + weight * 0.1;
  if (state === "connecting") return 0.22 + weight * 0.14;
  if (state === "thinking") return 0.26 + weight * 0.22 + level * 0.2;
  const combined = Math.max(band, level * weight * 0.55);
  return Math.min(1, 0.18 + combined * 0.82);
}

/**
 * Compact circular Gemini-style Live voice pod docked directly below the chat interface.
 */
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
  onExpand,
  onEnd,
}: GeminiLiveOverlayProps) {
  const safeLevel = clamp01(level);
  const stateLabel = STATE_LABELS[state];
  const isError = state === "error" || state === "unsupported";
  const latestCaption =
    state === "speaking" || (liveAiText && !liveUserTranscript)
      ? liveAiText
      : liveUserTranscript || liveAiText;
  const latestSpeaker =
    state === "speaking" || (liveAiText && !liveUserTranscript) ? "AI" : "You";

  const podStyle: CssVarStyle = {
    "--sc-live-level": safeLevel.toFixed(3),
  };

  return (
    <section
      className="sc-live-pod"
      data-state={state}
      style={podStyle}
      aria-label="Live voice conversation pod"
    >
      <div className="sc-live-pod__row">
        <button
          type="button"
          className="sc-live-pod__orb"
          data-state={state}
          aria-label={getOrbAriaLabel(state, muted)}
          disabled={state === "unsupported"}
          onClick={onOrbTap}
        >
          <span className="sc-live-pod__orb-glow" aria-hidden="true" />
          <span className="sc-live-pod__orb-ring" aria-hidden="true" />
          <span className="sc-live-pod__orb-core" aria-hidden="true">
            {isError ? (
              <AlertCircle className="h-4 w-4 text-white" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4 text-white" aria-hidden="true" />
            )}
          </span>
        </button>

        <div className="sc-live-pod__meta min-w-0 flex-1">
          <div className="row flex-wrap items-center gap-x-2 gap-y-1">
            <span className="sc-live-pill sc-live-pill--compact" data-state={state}>
              <span className="sc-live-pill__dot" aria-hidden="true" />
              LIVE
            </span>
            <span className="text-xs font-semibold" aria-live="polite">
              {stateLabel}
            </span>
            <div className="sc-live-pod__wave" aria-hidden="true">
              {bands.map((band, idx) => (
                <span
                  key={idx}
                  className="sc-live-pod__bar"
                  style={{
                    transform: `scaleY(${getWaveScale(band, idx, state, safeLevel).toFixed(3)})`,
                  }}
                />
              ))}
            </div>
          </div>

          {error || state === "unsupported" ? (
            <div role="alert" className="sc-live-pod__error mt-1 text-[0.74rem]">
              {error ?? "Voice isn't supported in this browser. Type your message instead."}
            </div>
          ) : captionsEnabled && latestCaption ? (
            <div className="sc-live-pod__caption" aria-live="polite">
              <span className="font-semibold opacity-80">{latestSpeaker}: </span>
              <span>{latestCaption}</span>
            </div>
          ) : (
            <div className="muted mt-0.5 text-[0.73rem]">
              {state === "speaking"
                ? "Tap orb to interrupt"
                : state === "paused"
                  ? "Paused — tap mic or orb to resume"
                  : "Speak naturally…"}
            </div>
          )}
        </div>

        <div className="sc-live-pod__actions">
          <button
            type="button"
            className="sc-live-pod__btn"
            data-active={!muted && state !== "paused" ? "true" : "false"}
            aria-label={muted ? "Unmute microphone" : "Mute microphone"}
            aria-pressed={muted}
            onClick={onToggleMute}
          >
            {muted ? (
              <MicOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className="sc-live-pod__btn"
            data-active={speakerEnabled ? "true" : "false"}
            aria-label={speakerEnabled ? "Mute AI voice" : "Enable AI voice"}
            aria-pressed={!speakerEnabled}
            onClick={onToggleSpeaker}
          >
            {speakerEnabled ? (
              <Volume2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <VolumeX className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            className="sc-live-pod__btn"
            data-active={captionsEnabled ? "true" : "false"}
            aria-label={captionsEnabled ? "Hide live captions" : "Show live captions"}
            aria-pressed={captionsEnabled}
            onClick={onToggleCaptions}
          >
            {captionsEnabled ? (
              <Captions className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CaptionsOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
          </button>

          {onExpand ? (
            <button
              type="button"
              className="sc-live-pod__btn"
              aria-label="Open chat window"
              title="Open chat"
              onClick={onExpand}
            >
              <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          ) : null}

          <button
            type="button"
            className="sc-live-pod__btn sc-live-pod__btn--end"
            aria-label="End Live session"
            title="End Live"
            onClick={onEnd}
          >
            <PhoneOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
