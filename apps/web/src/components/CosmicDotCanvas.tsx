"use client";

/**
 * Background canvas host kept lightweight so both Light and Dark themes
 * render the user's exact studio wallpaper images cleanly via CSS.
 */
export function CosmicDotCanvas({
  className,
}: {
  readonly count?: number;
  readonly className?: string;
}) {
  return (
    <div
      aria-hidden="true"
      className={className}
      style={{
        display: "block",
        width: "100%",
        height: "100%",
        pointerEvents: "none",
      }}
    />
  );
}
