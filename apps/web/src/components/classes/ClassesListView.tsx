"use client";

import type {
  AcademicCatalogPayload,
  AuthenticatedUser,
  ClassRoomDto,
} from "@smartcampus/contracts";
import { ClassAvatar } from "./ClassAvatar";
import { ClassCreateModal } from "./ClassCreateModal";
import { ClassJoinModal } from "./ClassJoinModal";

export function ClassesListView({
  user,
  classes,
  catalog,
  error,
  notice,
  showCreateModal,
  showJoinModal,
  onOpenCreate,
  onCloseCreate,
  onOpenJoin,
  onCloseJoin,
  onSelectClass,
  onCreated,
  onJoined,
}: {
  readonly user: AuthenticatedUser;
  readonly classes: readonly ClassRoomDto[];
  readonly catalog: AcademicCatalogPayload | null;
  readonly error: string | null;
  readonly notice: string | null;
  readonly showCreateModal: boolean;
  readonly showJoinModal: boolean;
  readonly onOpenCreate: () => void;
  readonly onCloseCreate: () => void;
  readonly onOpenJoin: () => void;
  readonly onCloseJoin: () => void;
  readonly onSelectClass: (cls: ClassRoomDto) => void;
  readonly onCreated: (newId: string) => Promise<void>;
  readonly onJoined: (joinedId: string, message: string) => Promise<void>;
}) {
  const canCreateClass = user.role === "teacher";

  return (
    <div className="stack sc-step-enter" key="classes-list">
      <section
        className="card row"
        style={{
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <h1 className="page-title" style={{ margin: 0 }}>
            Classes
          </h1>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>
            {canCreateClass
              ? "Create your class groups, share Student or Teacher QR invites, and appoint a Class CR."
              : "Open a class workspace for group chat, notes, schedule, events, and assignments."}
          </p>
        </div>
        <div className="row" style={{ gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="btn btn--secondary" onClick={onOpenJoin}>
            + Join via Code / QR
          </button>
          {canCreateClass && (
            <button type="button" className="btn sc-btn-primary" onClick={onOpenCreate}>
              + Create Class
            </button>
          )}
        </div>
      </section>

      {error ? <div className="sc-alert sc-alert--error">{error}</div> : null}
      {notice ? <div className="sc-alert sc-alert--success">{notice}</div> : null}

      {classes.length === 0 ? (
        <section className="card stack" style={{ textAlign: "center", padding: "36px 24px" }}>
          <h2 className="card__title" style={{ margin: 0 }}>
            No classes yet
          </h2>
          <p className="muted" style={{ margin: "4px auto 0", maxWidth: "460px" }}>
            {canCreateClass
              ? "Create your first class using + Create Class above to generate invite links, QR codes, and a class space."
              : "Join a class using + Join via Code / QR above from your teacher or CR."}
          </p>
        </section>
      ) : (
        <div className="grid-2">
          {classes.map((cls) => (
            <button
              key={cls.id}
              type="button"
              onClick={() => onSelectClass(cls)}
              className="card stack sc-hover-lift"
              style={{
                textAlign: "left",
                cursor: "pointer",
                width: "100%",
                border: "1px solid var(--border)",
                transition: "transform 160ms ease, border-color 160ms ease",
              }}
            >
              <div
                className="row"
                style={{ justifyContent: "space-between", alignItems: "center", gap: "12px" }}
              >
                <div className="row" style={{ gap: "12px", alignItems: "center", minWidth: 0 }}>
                  <ClassAvatar name={cls.name} logoUrl={cls.logoUrl} size={48} />
                  <div style={{ minWidth: 0 }}>
                    <strong style={{ display: "block", fontSize: "1.05rem" }}>{cls.name}</strong>
                    <div className="muted" style={{ fontSize: "0.82rem" }}>
                      {cls.branchName ?? cls.collegeName ?? "Campus Class"}
                      {cls.semesterLabel ? ` · ${cls.semesterLabel}` : ""}
                    </div>
                  </div>
                </div>
                <span className="badge badge--ok">Open →</span>
              </div>

              {cls.description ? (
                <p className="muted" style={{ margin: 0, fontSize: "0.84rem" }}>
                  {cls.description}
                </p>
              ) : null}

              <div
                className="row"
                style={{
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: "0.8rem",
                }}
              >
                <span className="muted">
                  Teacher: {cls.classTeacher?.displayName ?? "Faculty"}
                  {cls.cr ? ` · CR: ${cls.cr.displayName}` : ""}
                </span>
                <span className="badge badge--pending">{cls.memberCount ?? 0} students</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {showCreateModal && (
        <ClassCreateModal
          catalog={catalog}
          defaultBranchId={user.branchIds[0] ?? ""}
          onClose={onCloseCreate}
          onCreated={onCreated}
        />
      )}

      {showJoinModal && (
        <ClassJoinModal userRole={user.role} onClose={onCloseJoin} onJoined={onJoined} />
      )}
    </div>
  );
}
