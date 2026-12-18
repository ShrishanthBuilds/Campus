import { createHmac, timingSafeEqual } from "node:crypto";

export interface SignedFileTokenPayload {
  readonly fileId: string;
  readonly userId: string;
  readonly expMs: number;
  readonly disposition: "inline" | "attachment";
  readonly secret: string;
}

function hmacSignature(
  secret: string,
  fileId: string,
  userId: string,
  expMs: number,
  disposition: "inline" | "attachment",
): string {
  const canonical = `${fileId}|${userId}|${expMs}|${disposition}`;
  return createHmac("sha256", secret).update(canonical).digest("base64url");
}

export function createSignedFileToken(payload: SignedFileTokenPayload): {
  readonly exp: string;
  readonly sig: string;
  readonly uid: string;
  readonly mode: "inline" | "attachment";
} {
  const sig = hmacSignature(
    payload.secret,
    payload.fileId,
    payload.userId,
    payload.expMs,
    payload.disposition,
  );
  return {
    exp: String(payload.expMs),
    sig,
    uid: payload.userId,
    mode: payload.disposition,
  };
}

export function verifySignedFileToken(input: {
  readonly fileId: string;
  readonly userId: string;
  readonly exp: string;
  readonly sig: string;
  readonly disposition: "inline" | "attachment";
  readonly secret: string;
  readonly nowMs?: number;
}): boolean {
  const expNum = Number.parseInt(input.exp, 10);
  if (!Number.isFinite(expNum) || expNum <= (input.nowMs ?? Date.now())) {
    return false;
  }
  if (!input.userId || !input.sig) {
    return false;
  }

  const expected = hmacSignature(
    input.secret,
    input.fileId,
    input.userId,
    expNum,
    input.disposition,
  );
  const a = Buffer.from(input.sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
