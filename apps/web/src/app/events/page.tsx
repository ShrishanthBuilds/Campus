import { redirect } from "next/navigation";

// Events now live inside each class workspace (Classes → Events tab).
export default function EventsPage() {
  redirect("/classes");
}
