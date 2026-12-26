"use client";

import Image from "next/image";

function isSafeImageSrc(raw: string | null | undefined): raw is string {
  if (!raw) return false;
  const val = raw.trim();
  if (val.startsWith("/") && !val.startsWith("//")) return true;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val)) return true;
  try {
    const parsed = new URL(val);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export function ClassAvatar({
  name,
  logoUrl,
  size = 44,
}: {
  readonly name: string;
  readonly logoUrl: string | null;
  readonly size?: number;
}) {
  if (isSafeImageSrc(logoUrl)) {
    return (
      <Image
        src={logoUrl}
        alt={name}
        width={size}
        height={size}
        unoptimized
        style={{
          width: size,
          height: size,
          borderRadius: "12px",
          objectFit: "cover",
          border: "1px solid var(--border)",
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: "12px",
        background: "linear-gradient(135deg, #0ea5e9, #6366f1)",
        color: "#ffffff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: size > 40 ? "1.05rem" : "0.86rem",
        flexShrink: 0,
      }}
    >
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}
