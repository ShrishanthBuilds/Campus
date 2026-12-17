"use client";

import type { LibraryResourceDto } from "@smartcampus/contracts";
import { NotesWorkspace } from "../NotesWorkspace";

export function ClassNotesPanel({
  classNameTitle,
  branchId,
  classNotes,
}: {
  readonly classNameTitle: string;
  readonly branchId: string | null;
  readonly classNotes: readonly LibraryResourceDto[];
}) {
  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <h2 className="card__title" style={{ margin: 0 }}>
          Class Notes — {classNameTitle}
        </h2>
      </div>
      {classNotes.length === 0 ? (
        <p className="muted">No notes linked to this class yet.</p>
      ) : (
        <div className="stack" style={{ gap: "8px" }}>
          {classNotes.map((n) => (
            <div key={n.id} className="list-item row" style={{ justifyContent: "space-between" }}>
              <div>
                <strong>{n.generatedName ?? n.originalName}</strong>
                <div className="muted" style={{ fontSize: "0.82rem" }}>
                  {n.subjectName ?? "Resource"}
                  {n.moduleName ? ` · ${n.moduleName}` : ""}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <NotesWorkspace initialBranchId={branchId ?? undefined} />
    </div>
  );
}
