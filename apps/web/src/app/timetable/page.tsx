import { redirect } from "next/navigation";

export default function LegacyTimetableRedirectPage() {
  redirect("/schedule");
}
