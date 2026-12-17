import { LoadingScreen } from "./LoadingScreen";

export function RouteSkeleton({ message = "Loading workspace..." }: { readonly message?: string }) {
  return <LoadingScreen message={message} />;
}
