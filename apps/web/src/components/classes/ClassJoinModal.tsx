"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { joinClassByCode } from "../../lib/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";

interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export function ClassJoinModal({
  userRole,
  onClose,
  onJoined,
}: {
  readonly userRole: string;
  readonly onClose: () => void;
  readonly onJoined: (classId: string, message: string) => void;
}) {
  const [codeInput, setCodeInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [scanningCamera, setScanningCamera] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startTimerRef = useRef<number | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  function stopCamera() {
    if (startTimerRef.current !== null) {
      window.clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) t.stop();
      streamRef.current = null;
    }
    if (mountedRef.current) {
      setScanningCamera(false);
    }
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, []);

  async function submitCode(raw: string) {
    const clean = raw.trim();
    if (!clean) {
      setError("Enter a class invite code or paste the invite link.");
      return;
    }
    setError(null);
    setSubmitting(true);
    const res = await joinClassByCode(clean);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error.message);
      return;
    }
    stopCamera();
    onJoined(
      res.data.classId,
      res.data.joinedAs === "teacher"
        ? `Joined ${res.data.className} as Co-Teacher!`
        : `Joined ${res.data.className}!`,
    );
  }

  async function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    await submitCode(codeInput);
  }

  async function handleQrImageUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setHint(null);
    if (typeof window === "undefined" || !window.BarcodeDetector) {
      setError(
        "QR image decoding is not supported in this browser engine. Please paste the invite code or link below.",
      );
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      let decoded: string | undefined;
      try {
        const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
        const results = await detector.detect(bitmap);
        decoded = results[0]?.rawValue?.trim();
      } finally {
        bitmap.close?.();
      }
      if (!decoded) {
        setError("No QR code found in the selected image.");
        return;
      }
      setCodeInput(decoded);
      setHint("QR code detected! Joining class...");
      await submitCode(decoded);
    } catch {
      setError("Could not read QR code from image. Paste the class invite code manually.");
    }
  }

  async function startCameraScan() {
    setError(null);
    setHint(null);
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      !window.BarcodeDetector
    ) {
      setError(
        "Live camera QR scanning requires browser BarcodeDetector support. Upload a QR image or paste the code instead.",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (!mountedRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      streamRef.current = stream;
      setScanningCamera(true);
      startTimerRef.current = window.setTimeout(() => {
        startTimerRef.current = null;
        if (videoRef.current && streamRef.current) {
          videoRef.current.srcObject = streamRef.current;
          void videoRef.current.play().catch(() => undefined);
        }
      }, 60);

      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      let detecting = false;
      scanTimerRef.current = window.setInterval(async () => {
        if (!videoRef.current || !streamRef.current || !mountedRef.current) {
          stopCamera();
          return;
        }
        if (detecting) return;
        detecting = true;
        try {
          const hits = await detector.detect(videoRef.current);
          const raw = hits[0]?.rawValue?.trim();
          if (raw && mountedRef.current) {
            setCodeInput(raw);
            stopCamera();
            await submitCode(raw);
          }
        } catch {
          // Wait for next frame
        } finally {
          detecting = false;
        }
      }, 450);
    } catch {
      setError("Camera access denied or unavailable.");
      stopCamera();
    }
  }

  function handleClose() {
    stopCamera();
    onClose();
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent className="max-w-[480px]">
        <div className="row items-center justify-between">
          <DialogTitle className="card__title m-0">Join a Class</DialogTitle>
          <button type="button" className="btn btn--secondary" onClick={handleClose}>
            Close
          </button>
        </div>

        <DialogDescription className="muted m-0 text-[0.86rem]">
          {userRole === "teacher"
            ? "Enter a Teacher Invite Code (TCH-...) or scan a Teacher QR code to co-teach a class."
            : "Enter a Class Invite Code, paste an invite link, or scan/upload the class QR code."}
        </DialogDescription>

        {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
        {hint ? <div className="sc-alert sc-alert--success">{hint}</div> : null}

        <form className="stack" onSubmit={(e) => void handleFormSubmit(e)}>
          <label className="sc-field">
            <span className="sc-field__label">Class Code or Invite Link</span>
            <input
              className="input sc-input sc-input--lg"
              required
              placeholder={
                userRole === "teacher"
                  ? "e.g. TCH-7F12AB34"
                  : "e.g. A1B2C3D4 or https://.../join/..."
              }
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
            />
          </label>
          <button type="submit" className="btn sc-btn-primary" disabled={submitting}>
            {submitting ? "Joining..." : "Join Class"}
          </button>
        </form>

        <div className="sc-divider" role="separator">
          <span>or scan QR code</span>
        </div>

        <div className="row flex-wrap gap-2">
          <button
            type="button"
            className="btn btn--secondary flex-1"
            onClick={() => (scanningCamera ? stopCamera() : void startCameraScan())}
          >
            {scanningCamera ? "Stop Camera" : "Scan with Camera"}
          </button>
          <label className="btn btn--secondary flex-1 cursor-pointer text-center">
            Upload QR Image
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleQrImageUpload(e)}
            />
          </label>
        </div>

        {scanningCamera ? (
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-full max-h-60 rounded-xl border border-[var(--border)] bg-black"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
