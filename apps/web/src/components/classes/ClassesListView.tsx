"use client";

import { ArrowRight, GraduationCap, Plus, QrCode, Search } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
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
  const [searchQuery, setSearchQuery] = useState("");
  const deferredQuery = useDeferredValue(searchQuery);

  const filteredClasses = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return classes;
    return classes.filter((cls) => {
      const haystack = [
        cls.name,
        cls.branchName ?? "",
        cls.collegeName ?? "",
        cls.semesterLabel ?? "",
        cls.description ?? "",
        cls.classTeacher?.displayName ?? "",
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [classes, deferredQuery]);

  return (
    <div className="stack sc-step-enter sc-classes-shell" key="classes-list">
      <section className="card stack gap-3">
        <div className="row flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="page-title m-0">Classes</h1>
            <p className="muted m-0 mt-1 text-[0.88rem] leading-relaxed">
              {canCreateClass
                ? "Create your class spaces, share Student or Teacher QR invites, and appoint a Class CR."
                : "Everything for your courses in one calm space — chat, notes, schedule, events, and assignments."}
            </p>
          </div>
          <div className="row flex-wrap gap-2">
            <button
              type="button"
              className="btn btn--secondary inline-flex min-h-11 items-center justify-center gap-1.5"
              onClick={onOpenJoin}
            >
              <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>+ Join via Code / QR</span>
            </button>
            {canCreateClass && (
              <button
                type="button"
                className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-1.5"
                onClick={onOpenCreate}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>+ Create Class</span>
              </button>
            )}
          </div>
        </div>

        {classes.length >= 2 && (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="muted pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 opacity-70"
            />
            <input
              type="search"
              className="input sc-input min-h-10 w-full !pl-10"
              aria-label="Search classes"
              placeholder="Filter by class name, branch, semester, or teacher…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
        )}
      </section>

      {error ? (
        <div className="sc-alert sc-alert--error" role="alert">
          {error}
        </div>
      ) : null}
      {notice ? (
        <div className="sc-alert sc-alert--success" role="status">
          {notice}
        </div>
      ) : null}

      {classes.length === 0 ? (
        <section className="card stack sc-enter items-center px-6 py-10 text-center">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-strong,var(--border))] bg-[var(--surface-muted)] text-[var(--text)]"
          >
            <GraduationCap className="h-7 w-7 opacity-85" />
          </div>
          <div className="stack gap-1">
            <h2 className="card__title m-0">No classes yet</h2>
            <p className="muted mx-auto m-0 max-w-[460px] text-[0.9rem] leading-relaxed">
              {canCreateClass
                ? "Start by creating your first class to unlock invite links, QR codes, and a shared workspace."
                : "Your course hub is ready whenever you are — join your first class with a code or QR from your teacher or CR."}
            </p>
          </div>
          <div className="row mt-1 flex-wrap items-center justify-center gap-2.5">
            {canCreateClass ? (
              <button
                type="button"
                className="btn sc-btn-primary inline-flex min-h-11 items-center justify-center gap-1.5 px-5"
                onClick={onOpenCreate}
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Create Your First Class</span>
              </button>
            ) : null}
            <button
              type="button"
              className={`btn ${canCreateClass ? "btn--secondary" : "sc-btn-primary"} inline-flex min-h-11 items-center justify-center gap-1.5 px-5`}
              onClick={onOpenJoin}
            >
              <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Join via Code / QR</span>
            </button>
          </div>
        </section>
      ) : filteredClasses.length === 0 ? (
        <section className="card stack sc-enter items-center px-6 py-8 text-center">
          <p className="muted m-0 text-[0.92rem]">
            No classes match &ldquo;{searchQuery.trim()}&rdquo;.
          </p>
          <button
            type="button"
            className="btn btn--secondary inline-flex min-h-10 items-center justify-center px-4"
            onClick={() => setSearchQuery("")}
          >
            Clear filter
          </button>
        </section>
      ) : (
        <div className="grid-2">
          {filteredClasses.map((cls) => (
            <button
              key={cls.id}
              type="button"
              onClick={() => onSelectClass(cls)}
              className="card stack sc-hover-lift group w-full cursor-pointer border border-[var(--border)] text-left transition-all duration-150"
            >
              <div className="row items-center justify-between gap-3">
                <div className="row min-w-0 items-center gap-3">
                  <ClassAvatar name={cls.name} logoUrl={cls.logoUrl} size={48} />
                  <div className="min-w-0">
                    <strong className="block truncate text-[1.05rem]">{cls.name}</strong>
                    <div className="muted truncate text-[0.82rem]">
                      {cls.branchName ?? cls.collegeName ?? "Campus Class"}
                      {cls.semesterLabel ? ` · ${cls.semesterLabel}` : ""}
                    </div>
                  </div>
                </div>
                <span className="badge badge--ok inline-flex shrink-0 items-center gap-1">
                  <span>Open</span>
                  <ArrowRight
                    className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </span>
              </div>

              {cls.description ? (
                <p className="muted m-0 line-clamp-2 text-[0.84rem] leading-relaxed">
                  {cls.description}
                </p>
              ) : null}

              <div className="row flex-wrap items-center justify-between gap-2 text-[0.8rem]">
                <span className="muted truncate">
                  Teacher: {cls.classTeacher?.displayName ?? "Faculty"}
                  {cls.cr ? ` · CR: ${cls.cr.displayName}` : ""}
                </span>
                <span className="badge badge--pending shrink-0">
                  {cls.memberCount ?? 0} students
                </span>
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
