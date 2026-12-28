/**
 * Shared guard so AppShell / QueryProvider do not clear one-shot chunk-reload
 * sessionStorage flags while an error boundary is still mounted on screen.
 */
let mountedErrorBoundaryCount = 0;

export function markErrorBoundaryMounted(): void {
  mountedErrorBoundaryCount += 1;
}

export function unmarkErrorBoundaryMounted(): void {
  mountedErrorBoundaryCount = Math.max(0, mountedErrorBoundaryCount - 1);
}

export function hasActiveErrorBoundary(): boolean {
  return mountedErrorBoundaryCount > 0;
}

export function isChunkLoadError(err: Error): boolean {
  const msg = `${err.name} ${err.message}`.toLowerCase();
  return (
    msg.includes("chunkloaderror") ||
    msg.includes("loading chunk") ||
    msg.includes("failed to fetch dynamically imported module") ||
    msg.includes("importing a module script failed")
  );
}

export function tryOneShotChunkReload(storageKey: string, err: Error): void {
  if (typeof window === "undefined" || !isChunkLoadError(err)) return;
  try {
    if (!window.sessionStorage.getItem(storageKey)) {
      window.sessionStorage.setItem(storageKey, "1");
      window.location.reload();
    }
  } catch {
    // Ignore storage access errors in strict privacy modes
  }
}
