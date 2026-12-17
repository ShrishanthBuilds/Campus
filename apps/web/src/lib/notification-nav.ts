import type { NotificationDto } from "@smartcampus/contracts";

/**
 * Resolve the destination route for a notification so clicking it redirects
 * directly to the relevant workspace or class tab.
 */
export function resolveNotificationHref(n: NotificationDto): string {
  const classId = n.classId ?? null;

  if (n.type === "timetable_change") {
    return classId ? `/classes?classId=${encodeURIComponent(classId)}&tab=schedule` : "/schedule";
  }

  if (n.type === "assignment_due") {
    return classId ? `/classes?classId=${encodeURIComponent(classId)}&tab=assignments` : "/classes";
  }

  if (n.type === "event_reminder" || n.type === "event_update" || n.type === "exam_alert") {
    return classId ? `/classes?classId=${encodeURIComponent(classId)}&tab=events` : "/calendar";
  }

  if (n.type === "teacher_instruction" || n.type === "announcement") {
    return classId ? `/classes?classId=${encodeURIComponent(classId)}&tab=chat` : "/classes";
  }

  if (classId) {
    return `/classes?classId=${encodeURIComponent(classId)}`;
  }

  const lowerTitle = n.title.toLowerCase();
  if (lowerTitle.includes("approval") || lowerTitle.includes("teacher request")) {
    return "/approvals";
  }
  if (lowerTitle.includes("cr") || lowerTitle.includes("class")) {
    return "/classes";
  }

  return "/";
}
