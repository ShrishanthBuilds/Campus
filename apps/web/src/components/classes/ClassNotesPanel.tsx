"use client";

import type { LibraryResourceDto } from "@smartcampus/contracts";
import { NotesWorkspace } from "../NotesWorkspace";

export function ClassNotesPanel({
  classId,
  classNameTitle,
  branchId,
}: {
  readonly classId?: string;
  readonly classNameTitle: string;
  readonly branchId: string | null;
  readonly classNotes?: readonly LibraryResourceDto[];
}) {
  return (
    <NotesWorkspace
      {...(classId ? { initialClassId: classId } : {})}
      initialClassName={classNameTitle}
      {...(branchId ? { initialBranchId: branchId } : {})}
    />
  );
}
