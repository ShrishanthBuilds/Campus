"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getSpeechRecognitionConstructor,
  getSpeechRecognitionErrorMessage,
  isSpeechRecognitionSupported,
  type SpeechRecognitionErrorEvent,
  type SpeechRecognitionInstance,
  type SpeechRecognitionResultEvent,
} from "./speech-utils";

export interface UseVoiceInputOptions {
  readonly lang?: string;
  readonly onTranscript?: (text: string, isFinal: boolean) => void;
  readonly onError?: (message: string) => void;
}

export interface UseVoiceInputResult {
  readonly supported: boolean;
  readonly listening: boolean;
  readonly interimTranscript: string;
  readonly error: string | null;
  readonly start: () => void;
  readonly stop: () => void;
  readonly toggle: () => void;
  readonly clearError: () => void;
}

const UNSUPPORTED_MESSAGE =
  "Voice input isn't supported in this browser. Try Chrome, Edge, or Safari.";

export function useVoiceInput(options: UseVoiceInputOptions = {}): UseVoiceInputResult {
  const { lang, onTranscript, onError } = options;

  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const activeRef = useRef(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const langRef = useRef(lang);
  const onTranscriptRef = useRef(onTranscript);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    mountedRef.current = true;
    setSupported(isSpeechRecognitionSupported());

    return () => {
      mountedRef.current = false;
      activeRef.current = false;
      const instance = recognitionRef.current;
      recognitionRef.current = null;
      if (instance) {
        instance.onstart = null;
        instance.onresult = null;
        instance.onerror = null;
        instance.onend = null;
        try {
          instance.abort();
        } catch {
          // Ignore abort errors during teardown
        }
      }
    };
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const stop = useCallback(() => {
    activeRef.current = false;
    const instance = recognitionRef.current;
    if (mountedRef.current) {
      setListening(false);
      setInterimTranscript("");
    }
    if (instance) {
      try {
        instance.stop();
      } catch {
        // Ignore stop errors if recognition already stopped
      }
    }
  }, []);

  const start = useCallback(() => {
    if (activeRef.current) return;

    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      if (mountedRef.current) {
        setSupported(false);
        setError(UNSUPPORTED_MESSAGE);
      }
      onErrorRef.current?.(UNSUPPORTED_MESSAGE);
      return;
    }

    const previous = recognitionRef.current;
    if (previous) {
      recognitionRef.current = null;
      previous.onstart = null;
      previous.onresult = null;
      previous.onerror = null;
      previous.onend = null;
      try {
        previous.abort();
      } catch {
        // Ignore abort errors before starting a fresh instance
      }
    }

    let recognition: SpeechRecognitionInstance;
    try {
      recognition = new RecognitionCtor();
    } catch {
      const msg = "Could not start voice input. Please try again.";
      if (mountedRef.current) setError(msg);
      onErrorRef.current?.(msg);
      return;
    }

    const resolvedLang =
      langRef.current ??
      (typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US");

    recognition.lang = resolvedLang;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return;
      activeRef.current = true;
      setListening(true);
      setError(null);
    };

    recognition.onresult = (event: SpeechRecognitionResultEvent) => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return;

      let finalChunk = "";
      let interimChunk = "";

      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) continue;
        const alternative = result[0];
        if (!alternative?.transcript) continue;

        if (result.isFinal) {
          finalChunk += alternative.transcript;
        } else {
          interimChunk += alternative.transcript;
        }
      }

      const trimmedInterim = interimChunk.trim();
      setInterimTranscript(trimmedInterim);

      const trimmedFinal = finalChunk.trim();
      if (trimmedFinal) {
        onTranscriptRef.current?.(trimmedFinal, true);
      } else if (trimmedInterim) {
        onTranscriptRef.current?.(trimmedInterim, false);
      }
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      if (!mountedRef.current || recognitionRef.current !== recognition) return;

      if (event.error === "aborted") {
        return;
      }

      const message = getSpeechRecognitionErrorMessage(event.error);
      if (message) {
        setError(message);
        onErrorRef.current?.(message);
      }

      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed" ||
        event.error === "audio-capture"
      ) {
        activeRef.current = false;
        setListening(false);
        setInterimTranscript("");
      }
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
      activeRef.current = false;
      if (!mountedRef.current) return;
      setListening(false);
      setInterimTranscript("");
    };

    recognitionRef.current = recognition;
    activeRef.current = true;
    setError(null);
    setInterimTranscript("");

    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      activeRef.current = false;
      const msg = "Could not start voice input. Please try again.";
      if (mountedRef.current) {
        setListening(false);
        setError(msg);
      }
      onErrorRef.current?.(msg);
    }
  }, []);

  const toggle = useCallback(() => {
    if (activeRef.current || listening) {
      stop();
    } else {
      start();
    }
  }, [listening, start, stop]);

  return {
    supported,
    listening,
    interimTranscript,
    error,
    start,
    stop,
    toggle,
    clearError,
  };
}
