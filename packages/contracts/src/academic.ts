/**
 * Shared academic core & timetable contracts (Phase 3).
 *
 * Timetable cells expose the subject name and server-owned color slot only —
 * room numbers are never included in timetable payloads (AGENTS.md §8).
 */

export interface ColorSlotDto {
  readonly id?: string;
  readonly slot: number;
  readonly name: string;
  readonly hexColor: string;
}

export interface BranchDto {
  readonly id: string;
  readonly collegeId: string;
  readonly name: string;
  readonly code: string;
}

export interface SemesterDto {
  readonly id: string;
  readonly branchId: string;
  readonly name: string;
  readonly code: string;
  readonly academicYear: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly isActive: boolean;
}

export interface SectionDto {
  readonly id: string;
  readonly branchId: string;
  readonly semesterId: string;
  readonly name: string;
  readonly code: string | null;
  readonly capacity: number | null;
}

export interface SubjectDto {
  readonly id: string;
  readonly branchId: string;
  readonly semesterId: string | null;
  readonly code: string;
  readonly name: string;
  readonly colorSlot: ColorSlotDto;
}

/**
 * A single timetable cell as returned to Web, Mobile, and WhatsApp.
 * Deliberately omits `room` (AGENTS.md §8).
 */
export interface TimetableCellDto {
  readonly id: string;
  readonly sectionId: string;
  readonly subjectId: string;
  readonly teacherId: string | null;
  readonly semesterId: string;
  readonly dayOfWeek: number;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly subject: {
    readonly id: string;
    readonly name: string;
    readonly code: string;
    readonly colorSlot: ColorSlotDto;
  };
}

export interface CurrentAndNextClassPayload {
  readonly currentClass: TimetableCellDto | null;
  readonly nextClass: TimetableCellDto | null;
}

export interface MatchedClassTimetableDto {
  readonly classId: string;
  readonly className: string;
  readonly sectionId: string;
  readonly cells: readonly TimetableCellDto[];
}

export interface CreateBranchRequest {
  readonly collegeId: string;
  readonly name: string;
  readonly code: string;
}

export interface CreateSemesterRequest {
  readonly branchId: string;
  readonly name: string;
  readonly code: string;
  readonly academicYear: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly isActive?: boolean;
}

export interface CreateSectionRequest {
  readonly branchId: string;
  readonly semesterId: string;
  readonly name: string;
  readonly code?: string;
  readonly capacity?: number;
}

export interface CreateSubjectRequest {
  readonly branchId: string;
  readonly semesterId?: string;
  readonly code: string;
  readonly name: string;
  readonly colorSlotId?: string;
}

export interface CreateTimetableEntryRequest {
  readonly sectionId: string;
  readonly subjectId: string;
  readonly teacherId?: string;
  readonly dayOfWeek: number;
  readonly startsAt: string;
  readonly endsAt: string;
  /** Stored administratively; never returned in timetable cells. */
  readonly room?: string;
}

export type AssignmentStatus = "active" | "closed";
export type SubmissionStatus = "submitted" | "graded" | "late";

export interface AssignmentSubmissionDto {
  readonly id: string;
  readonly assignmentId: string;
  readonly studentId: string;
  readonly studentName?: string;
  readonly studentEmail?: string;
  readonly content: string | null;
  readonly attachmentUrl: string | null;
  readonly fileId: string | null;
  readonly status: SubmissionStatus;
  readonly marks: number | null;
  readonly feedback: string | null;
  readonly gradedById: string | null;
  readonly gradedAt: string | null;
  readonly submittedAt: string;
  readonly updatedAt: string;
}

export interface AssignmentDto {
  readonly id: string;
  readonly title: string;
  readonly description: string | null;
  readonly classId: string | null;
  readonly className: string | null;
  readonly branchId: string;
  readonly semesterId: string | null;
  readonly sectionId: string | null;
  readonly subjectId: string | null;
  readonly subjectLabel?: string | null;
  readonly subjectName: string | null;
  readonly subjectCode: string | null;
  readonly dueAt: string;
  readonly maxMarks: number;
  readonly status: AssignmentStatus;
  readonly createdById: string;
  readonly createdByName: string | null;
  readonly createdByRole: string | null;
  readonly attachmentName?: string | null;
  readonly attachmentMimeType?: string | null;
  readonly attachmentSizeBytes?: number | null;
  readonly hasAttachment?: boolean;
  readonly submissionCount: number;
  readonly totalStudents?: number;
  readonly mySubmission: AssignmentSubmissionDto | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Normalize semester labels ("Semester 3" -> "Sem 3") without appending year suffixes. */
export function formatSemLabel(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .trim()
    .replace(/\s*\(20\d{2}(?:[-–](?:20)?\d{2})?\)\s*$/i, "")
    .trim();
  return cleaned.replace(/^semester\s+/i, "Sem ").replace(/^SEM-(\d+)$/i, "Sem $1");
}

export interface CreateAssignmentRequest {
  readonly title: string;
  readonly description?: string;
  readonly classId?: string;
  readonly branchId?: string;
  readonly semesterId?: string;
  readonly sectionId?: string;
  readonly subjectId?: string;
  readonly subjectLabel?: string;
  readonly dueAt: string;
  readonly maxMarks?: number;
}

export interface SubmitAssignmentRequest {
  readonly content?: string;
  readonly attachmentUrl?: string;
  readonly fileId?: string;
}

export interface GradeSubmissionRequest {
  readonly marks: number;
  readonly feedback?: string;
}
