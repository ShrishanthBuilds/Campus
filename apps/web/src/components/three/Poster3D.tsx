"use client";

export type SceneName = "home" | "signin" | "assistant";

export function Poster3D({
  variant,
  compact = false,
}: {
  readonly variant: SceneName;
  readonly compact?: boolean;
}) {
  if (variant === "home" || variant === "signin") {
    return (
      <div className="sc-poster sc-poster--cosmic" aria-hidden="true" data-variant={variant}>
        <div className="sc-poster-dots" />
      </div>
    );
  }

  return (
    <div
      className="sc-poster"
      aria-hidden="true"
      data-variant={variant}
      style={{
        height: "100%",
        width: "100%",
        borderRadius: compact ? "999px" : "16px",
      }}
    >
      <div className="sc-poster__shape sc-poster__shape--1" />
      <div className="sc-poster__shape sc-poster__shape--2" />
      <div className="sc-poster__shape sc-poster__shape--3" />
      {!compact && (
        <>
          <div className="sc-poster__shape sc-poster__shape--4" />
          <div className="sc-poster__shape sc-poster__shape--5" />
        </>
      )}
    </div>
  );
}
