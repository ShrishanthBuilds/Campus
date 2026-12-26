import { LoadingScreen } from "./LoadingScreen";

export function RouteSkeleton({
  message = "Taking a breath — loading your workspace…",
}: {
  readonly message?: string;
}) {
  return <LoadingScreen message={message} subtitle="Everything's saved safely — almost ready." />;
}
