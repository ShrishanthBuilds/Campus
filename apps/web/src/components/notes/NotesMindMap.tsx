"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { LibraryResourceDto } from "@smartcampus/contracts";

interface MindMapColumnTheme {
  readonly accent: string;
  readonly headerBg: string;
  readonly headerBorder: string;
  readonly cardBg: string;
  readonly cardBorder: string;
}

const COLUMN_THEMES: readonly MindMapColumnTheme[] = [
  {
    accent: "#2563eb",
    headerBg: "linear-gradient(135deg, #2563eb, #1d4ed8)",
    headerBorder: "rgba(96, 165, 250, 0.55)",
    cardBg: "rgba(37, 99, 235, 0.08)",
    cardBorder: "rgba(96, 165, 250, 0.34)",
  },
  {
    accent: "#16a34a",
    headerBg: "linear-gradient(135deg, #16a34a, #15803d)",
    headerBorder: "rgba(74, 222, 128, 0.55)",
    cardBg: "rgba(22, 163, 74, 0.08)",
    cardBorder: "rgba(74, 222, 128, 0.34)",
  },
  {
    accent: "#ea580c",
    headerBg: "linear-gradient(135deg, #f97316, #ea580c)",
    headerBorder: "rgba(251, 146, 60, 0.55)",
    cardBg: "rgba(249, 115, 22, 0.08)",
    cardBorder: "rgba(251, 146, 60, 0.34)",
  },
  {
    accent: "#9333ea",
    headerBg: "linear-gradient(135deg, #9333ea, #7e22ce)",
    headerBorder: "rgba(192, 132, 252, 0.55)",
    cardBg: "rgba(147, 51, 234, 0.08)",
    cardBorder: "rgba(192, 132, 252, 0.34)",
  },
  {
    accent: "#0d9488",
    headerBg: "linear-gradient(135deg, #14b8a6, #0f766e)",
    headerBorder: "rgba(94, 234, 212, 0.55)",
    cardBg: "rgba(20, 184, 166, 0.08)",
    cardBorder: "rgba(94, 234, 212, 0.34)",
  },
  {
    accent: "#e11d48",
    headerBg: "linear-gradient(135deg, #f43f5e, #e11d48)",
    headerBorder: "rgba(251, 113, 133, 0.55)",
    cardBg: "rgba(244, 63, 94, 0.08)",
    cardBorder: "rgba(251, 113, 133, 0.34)",
  },
];

interface ModuleGroup {
  readonly moduleTitle: string;
  readonly items: readonly LibraryResourceDto[];
}

interface SubjectColumn {
  readonly key: string;
  readonly subjectTitle: string;
  readonly subtitle: string;
  readonly theme: MindMapColumnTheme;
  readonly modules: readonly ModuleGroup[];
  readonly totalNotes: number;
}

function PlayIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <polygon points="6,4 20,12 6,20" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M5 20h14" />
    </svg>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildMindMapColumns(resources: readonly LibraryResourceDto[]): SubjectColumn[] {
  const bySubject = new Map<string, LibraryResourceDto[]>();
  for (const r of resources) {
    const subjLabel = (r.subjectName ?? r.subjectCode ?? "General Class Notes").trim();
    const list = bySubject.get(subjLabel) ?? [];
    list.push(r);
    bySubject.set(subjLabel, list);
  }

  return [...bySubject.entries()]
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
    .map(([subjectTitle, items], idx) => {
      const byModule = new Map<string, LibraryResourceDto[]>();
      for (const item of items) {
        const modLabel = (item.moduleName ?? item.category ?? "Resources").trim() || "Resources";
        const mList = byModule.get(modLabel) ?? [];
        mList.push(item);
        byModule.set(modLabel, mList);
      }
      const modules: ModuleGroup[] = [...byModule.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([moduleTitle, modItems]) => ({ moduleTitle, items: modItems }));

      return {
        key: subjectTitle,
        subjectTitle,
        subtitle: `${modules.length} ${modules.length === 1 ? "module" : "modules"} · ${items.length} ${items.length === 1 ? "note" : "notes"}`,
        theme: COLUMN_THEMES[idx % COLUMN_THEMES.length]!,
        modules,
        totalNotes: items.length,
      };
    });
}

export function NotesMindMap({
  classNameTitle,
  resources,
  onPreview,
  onDownload,
  onToggleBookmark,
  onDelete,
  canDelete,
}: {
  readonly classNameTitle: string;
  readonly resources: readonly LibraryResourceDto[];
  readonly onPreview: (r: LibraryResourceDto) => void;
  readonly onDownload: (r: LibraryResourceDto) => void;
  readonly onToggleBookmark: (r: LibraryResourceDto) => void;
  readonly onDelete?: (r: LibraryResourceDto) => void;
  readonly canDelete: boolean;
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dragState, setDragState] = useState<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [openColKey, setOpenColKey] = useState<string | null>(null);
  const [closingColKey, setClosingColKey] = useState<string | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [pageByCol, setPageByCol] = useState<Record<string, number>>({});
  const [pageDirByCol, setPageDirByCol] = useState<Record<string, "next" | "prev">>({});
  const [viewportH, setViewportH] = useState<number>(760);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  const columns = useMemo(() => buildMindMapColumns(resources), [resources]);
  const totalModules = useMemo(
    () => columns.reduce((acc, col) => acc + col.modules.length, 0),
    [columns],
  );

  // Measure viewport height smoothly so stack page size always fits inside screen
  useEffect(() => {
    if (typeof window === "undefined") return;
    const syncViewport = () => setViewportH(window.innerHeight || 760);
    syncViewport();
    window.addEventListener("resize", syncViewport);
    return () => window.removeEventListener("resize", syncViewport);
  }, []);

  // Keep open subject valid when notes filter/list changes; default to first subject
  const activeOpenKey = useMemo(() => {
    if (columns.length === 0) return null;
    if (openColKey && columns.some((c) => c.key === openColKey)) {
      return openColKey;
    }
    return openColKey === "__none__" ? null : columns[0]!.key;
  }, [columns, openColKey]);

  const stackPageSize = Math.max(3, Math.min(6, Math.floor((viewportH - 340) / 96)));

  function toggleSubject(key: string) {
    // Opening Subject B automatically closes Subject A with smooth 220ms collapse
    const currentEffective =
      openColKey === "__none__" ? null : (openColKey ?? columns[0]?.key ?? null);
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (currentEffective && currentEffective !== key) {
      setClosingColKey(currentEffective);
      closeTimerRef.current = setTimeout(() => {
        setClosingColKey((prev) => (prev === currentEffective ? null : prev));
      }, 240);
    } else if (currentEffective === key) {
      setClosingColKey(key);
      closeTimerRef.current = setTimeout(() => {
        setClosingColKey((prev) => (prev === key ? null : prev));
      }, 240);
    } else {
      setClosingColKey(null);
    }
    setOpenColKey(currentEffective === key ? "__none__" : key);
  }

  function changeStackPage(
    colKey: string,
    nextPage: number,
    totalPages: number,
    dir: "next" | "prev",
  ) {
    const clamped = Math.max(0, Math.min(totalPages - 1, nextPage));
    setPageDirByCol((prev) => ({ ...prev, [colKey]: dir }));
    setPageByCol((prev) => ({ ...prev, [colKey]: clamped }));
  }

  // O(n) geometry constants for the SVG Bézier fan-out trunk above columns
  const colW = 264;
  const colGap = 28;
  const totalW = Math.max(640, columns.length * colW + Math.max(0, columns.length - 1) * colGap);
  const rootX = totalW / 2;
  const rootY = 18;
  const hdrY = 114;

  if (resources.length === 0) {
    return (
      <div
        className="card stack items-center justify-center py-12 text-center"
        style={{
          backgroundImage:
            "radial-gradient(circle at 1px 1px, rgba(148, 163, 184, 0.16) 1px, transparent 0)",
          backgroundSize: "20px 20px",
        }}
      >
        <div className="inline-flex h-16 w-16 items-center justify-center rounded-full border-2 border-teal-400/50 bg-teal-500/10 text-xl font-bold">
          {classNameTitle.slice(0, 2).toUpperCase()}
        </div>
        <h3 className="m-0 text-base font-bold">{classNameTitle} Notes Mind Map</h3>
        <p className="muted m-0 max-w-md text-sm">
          No notes have been added to {classNameTitle} yet.
        </p>
      </div>
    );
  }

  return (
    <div className="stack gap-3">
      {/* Desktop / Tablet GPU Pan-Zoom Metro-Rail Mind Map */}
      <div
        className="relative hidden overflow-hidden rounded-2xl border border-[var(--border)] md:block"
        style={{
          minHeight: "520px",
          backgroundImage:
            "linear-gradient(to right, rgba(148,163,184,0.09) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.09) 1px, transparent 1px)",
          backgroundSize: "24px 24px",
          cursor: dragState ? "grabbing" : "grab",
        }}
        onPointerDown={(e) => {
          if ((e.target as HTMLElement).closest("button, a, input")) return;
          setDragState({ startX: e.clientX, startY: e.clientY, origX: pan.x, origY: pan.y });
        }}
        onPointerMove={(e) => {
          if (!dragState) return;
          setPan({
            x: dragState.origX + (e.clientX - dragState.startX),
            y: dragState.origY + (e.clientY - dragState.startY),
          });
        }}
        onPointerUp={() => setDragState(null)}
        onPointerLeave={() => setDragState(null)}
      >
        {/* Top-left Zoom & Fit toolbar */}
        <div className="absolute right-3 top-3 z-20 row gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface,rgba(15,23,42,0.8))] px-2.5 py-1 backdrop-blur-md">
          <button
            type="button"
            className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
            aria-label="Zoom out mind map"
            onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.1).toFixed(2))))}
          >
            −
          </button>
          <span className="self-center px-1 text-xs font-semibold">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            className="btn btn--secondary !min-h-7 !px-2 !py-0.5 text-xs"
            aria-label="Zoom in mind map"
            onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
          >
            +
          </button>
          <button
            type="button"
            className="btn btn--secondary !min-h-7 !px-2.5 !py-0.5 text-xs"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
          >
            Fit
          </button>
        </div>

        <div className="overflow-x-auto px-6 py-7">
          <div
            style={{
              width: `${totalW}px`,
              margin: "0 auto",
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: "top center",
              willChange: "transform",
              transition: dragState ? "none" : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {/* Root Node + SVG Bezier Fan-Out Connectors */}
            <div className="relative" style={{ height: `${hdrY}px` }}>
              <svg
                width={totalW}
                height={hdrY}
                viewBox={`0 0 ${totalW} ${hdrY}`}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
              >
                {columns.map((col, idx) => {
                  const colCenterX = idx * (colW + colGap) + colW / 2;
                  const pathD = `M ${rootX} ${rootY + 62} C ${rootX} ${rootY + 95}, ${colCenterX} ${hdrY - 40}, ${colCenterX} ${hdrY}`;
                  return (
                    <path
                      key={col.key}
                      d={pathD}
                      fill="none"
                      stroke={col.theme.accent}
                      strokeOpacity={0.62}
                      strokeWidth={2.5}
                      strokeLinecap="round"
                    />
                  );
                })}
              </svg>

              {/* Circular Root Classification Hub */}
              <div
                className="absolute left-1/2 top-0 flex -translate-x-1/2 flex-col items-center justify-center rounded-full border-2 border-teal-400/60 bg-[var(--card-bg,rgba(15,23,42,0.88))] px-5 py-2.5 text-center shadow-lg backdrop-blur-md"
                style={{ minWidth: "190px" }}
              >
                <span className="text-xs font-extrabold uppercase tracking-wider text-teal-400">
                  Class Notes
                </span>
                <strong className="text-sm leading-tight">{classNameTitle}</strong>
                <span className="muted text-[0.7rem]">Root Mind Map Node</span>
              </div>
            </div>

            {/* Subject Columns + Metro-Rail Vertical Spines (Single-Open Accordion + Stack Pager) */}
            <div className="flex items-start" style={{ gap: `${colGap}px` }}>
              {columns.map((col) => {
                const isOpen = activeOpenKey === col.key;
                const renderAccordionContent = isOpen || closingColKey === col.key;
                const flatEntries = col.modules.flatMap((mod) =>
                  mod.items.map((item) => ({ moduleTitle: mod.moduleTitle, item })),
                );
                const totalPages = Math.max(1, Math.ceil(flatEntries.length / stackPageSize));
                const rawPage = pageByCol[col.key] ?? 0;
                const currentPage = Math.min(rawPage, totalPages - 1);
                const startIdx = currentPage * stackPageSize;
                const visibleEntries = flatEntries.slice(startIdx, startIdx + stackPageSize);
                const pageDir = pageDirByCol[col.key] ?? "next";
                const pagedModules: Array<{ moduleTitle: string; items: LibraryResourceDto[] }> =
                  [];
                for (const entry of visibleEntries) {
                  const last = pagedModules[pagedModules.length - 1];
                  if (last && last.moduleTitle === entry.moduleTitle) {
                    last.items.push(entry.item);
                  } else {
                    pagedModules.push({ moduleTitle: entry.moduleTitle, items: [entry.item] });
                  }
                }

                return (
                  <div
                    key={col.key}
                    style={{ width: `${colW}px`, flexShrink: 0 }}
                    className="stack gap-2.5"
                  >
                    {/* Solid Colored Category Header Card */}
                    <button
                      type="button"
                      onClick={() => toggleSubject(col.key)}
                      aria-expanded={isOpen}
                      className="w-full cursor-pointer rounded-xl px-3.5 py-2.5 text-left text-white shadow-md transition-transform active:scale-[0.99]"
                      style={{
                        background: col.theme.headerBg,
                        border: `1px solid ${col.theme.headerBorder}`,
                      }}
                    >
                      <div className="row items-center justify-between gap-2">
                        <strong className="truncate text-[0.92rem]">{col.subjectTitle}</strong>
                        <span className="text-xs font-bold opacity-90">{isOpen ? "−" : "+"}</span>
                      </div>
                      <div className="text-[0.72rem] opacity-90">{col.subtitle}</div>
                    </button>

                    {/* Smooth Single-Open Accordion + Paginated Metro-Rail Spine */}
                    <div
                      className="sc-accordion-body"
                      data-open={isOpen ? "true" : "false"}
                      aria-hidden={!isOpen}
                    >
                      <div className="sc-accordion-inner">
                        {renderAccordionContent && (
                          <div className="w-full min-w-0" style={{ paddingLeft: "14px" }}>
                            <div
                              className="relative flex w-full min-w-0 flex-col gap-2.5 pl-5 pt-0.5"
                              style={{
                                borderLeft: `2.5px solid ${col.theme.accent}`,
                              }}
                            >
                              {totalPages > 1 && (
                                <div
                                  className="row items-center justify-between gap-1.5 rounded-lg px-2.5 py-1 text-[0.72rem]"
                                  style={{
                                    background: col.theme.cardBg,
                                    border: `1px solid ${col.theme.cardBorder}`,
                                  }}
                                >
                                  <button
                                    type="button"
                                    className="btn btn--secondary !h-6 !min-h-6 !px-2 !py-0 text-[0.72rem] font-bold tracking-tight"
                                    aria-label={`Previous notes stack for ${col.subjectTitle}`}
                                    title="Previous notes (<<)"
                                    disabled={currentPage === 0}
                                    onClick={() =>
                                      changeStackPage(col.key, currentPage - 1, totalPages, "prev")
                                    }
                                  >
                                    {"<<"}
                                  </button>
                                  <span className="font-semibold">
                                    {currentPage + 1} / {totalPages} · {startIdx + 1}–
                                    {startIdx + visibleEntries.length} of {flatEntries.length}
                                  </span>
                                  <button
                                    type="button"
                                    className="btn btn--secondary !h-6 !min-h-6 !px-2 !py-0 text-[0.72rem] font-bold tracking-tight"
                                    aria-label={`Next notes stack for ${col.subjectTitle}`}
                                    title="Next notes (>>)"
                                    disabled={currentPage >= totalPages - 1}
                                    onClick={() =>
                                      changeStackPage(col.key, currentPage + 1, totalPages, "next")
                                    }
                                  >
                                    {">>"}
                                  </button>
                                </div>
                              )}

                              <div
                                key={`${col.key}-${currentPage}`}
                                className={`stack gap-2.5 ${pageDir === "prev" ? "sc-stack-prev" : "sc-stack-next"}`}
                              >
                                {pagedModules.map((mod) => (
                                  <div key={mod.moduleTitle} className="stack gap-1.5">
                                    <div className="relative flex items-center gap-1.5">
                                      <span
                                        aria-hidden="true"
                                        style={{
                                          position: "absolute",
                                          left: "-21px",
                                          width: "16px",
                                          height: "2px",
                                          background: col.theme.accent,
                                        }}
                                      />
                                      <span
                                        className="rounded-md px-2 py-0.5 text-[0.72rem] font-bold uppercase tracking-wide"
                                        style={{
                                          background: col.theme.cardBg,
                                          border: `1px solid ${col.theme.cardBorder}`,
                                          color: col.theme.accent,
                                        }}
                                      >
                                        {mod.moduleTitle}
                                      </span>
                                    </div>

                                    {mod.items.map((item) => {
                                      const title = item.generatedName ?? item.originalName;
                                      const ext = (
                                        item.originalName.split(".").pop() ?? "FILE"
                                      ).toUpperCase();
                                      return (
                                        <div
                                          key={item.id}
                                          className="relative w-full min-w-0 box-border rounded-xl p-2.5 transition-transform hover:-translate-y-0.5"
                                          style={{
                                            background: col.theme.cardBg,
                                            border: `1px solid ${col.theme.cardBorder}`,
                                          }}
                                        >
                                          <span
                                            aria-hidden="true"
                                            style={{
                                              position: "absolute",
                                              left: "-21px",
                                              top: "18px",
                                              width: "16px",
                                              height: "2px",
                                              background: col.theme.accent,
                                              opacity: 0.65,
                                            }}
                                          />
                                          <div className="flex min-w-0 items-start justify-between gap-2">
                                            <button
                                              type="button"
                                              onClick={() => onPreview(item)}
                                              className="min-w-0 flex-1 break-words cursor-pointer text-left text-[0.83rem] font-bold leading-snug hover:underline"
                                            >
                                              {title}
                                            </button>
                                            <button
                                              type="button"
                                              aria-label={
                                                item.isBookmarked
                                                  ? `Unbookmark ${title}`
                                                  : `Bookmark ${title}`
                                              }
                                              onClick={() => onToggleBookmark(item)}
                                              className="shrink-0 cursor-pointer text-sm leading-none opacity-80 hover:opacity-100"
                                              title={item.isBookmarked ? "Saved" : "Save"}
                                            >
                                              {item.isBookmarked ? "★" : "☆"}
                                            </button>
                                          </div>
                                          <div className="muted mt-1 text-[0.72rem]">
                                            {ext} · {formatBytes(item.sizeBytes)}
                                          </div>
                                          {item.summary ? (
                                            <p className="muted mt-1 line-clamp-2 text-[0.72rem] leading-snug">
                                              {item.summary}
                                            </p>
                                          ) : null}
                                          <div className="row mt-2 items-center justify-between gap-1.5">
                                            <div className="row items-center gap-1.5">
                                              <button
                                                type="button"
                                                aria-label={`Open ${title}`}
                                                title="Open here"
                                                className="btn sc-btn-primary !h-7 !min-h-7 !w-8 !rounded-lg !p-0 inline-flex items-center justify-center"
                                                onClick={() => onPreview(item)}
                                              >
                                                <PlayIcon />
                                              </button>
                                              <button
                                                type="button"
                                                aria-label={`Download ${title}`}
                                                title="Download file"
                                                className="btn btn--secondary !h-7 !min-h-7 !w-8 !rounded-lg !p-0 inline-flex items-center justify-center"
                                                onClick={() => onDownload(item)}
                                              >
                                                <DownloadIcon />
                                              </button>
                                            </div>
                                            {canDelete && onDelete && (
                                              <button
                                                type="button"
                                                className="btn btn--danger !min-h-7 !px-2 !py-0.5 text-[0.72rem]"
                                                onClick={() => onDelete(item)}
                                              >
                                                Delete
                                              </button>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Accessible Collapsible Tree View (<768px) */}
      <div className="md:hidden">
        <div className="stack gap-2.5" role="tree" aria-label={`${classNameTitle} Notes Tree`}>
          {columns.map((col) => {
            const isOpen = activeOpenKey === col.key;
            const renderMobileAccordionContent = isOpen || closingColKey === col.key;
            const flatEntries = col.modules.flatMap((mod) =>
              mod.items.map((item) => ({ moduleTitle: mod.moduleTitle, item })),
            );
            const totalPages = Math.max(1, Math.ceil(flatEntries.length / stackPageSize));
            const currentPage = Math.min(pageByCol[col.key] ?? 0, totalPages - 1);
            const startIdx = currentPage * stackPageSize;
            const visibleEntries = flatEntries.slice(startIdx, startIdx + stackPageSize);
            const pageDir = pageDirByCol[col.key] ?? "next";

            return (
              <div
                key={col.key}
                role="treeitem"
                aria-expanded={isOpen}
                aria-selected={isOpen}
                className="stack gap-1.5"
              >
                <button
                  type="button"
                  onClick={() => toggleSubject(col.key)}
                  className="w-full cursor-pointer rounded-xl px-3.5 py-2.5 text-left text-white shadow"
                  style={{ background: col.theme.headerBg }}
                >
                  <div className="row items-center justify-between">
                    <strong>{col.subjectTitle}</strong>
                    <span>{isOpen ? "−" : "+"}</span>
                  </div>
                  <div className="text-xs opacity-90">{col.subtitle}</div>
                </button>
                <div
                  className="sc-accordion-body"
                  data-open={isOpen ? "true" : "false"}
                  aria-hidden={!isOpen}
                >
                  <div className="sc-accordion-inner">
                    {renderMobileAccordionContent && (
                      <div className="w-full min-w-0" style={{ paddingLeft: "10px" }}>
                        <div
                          className="stack gap-2 pl-4 pt-1"
                          style={{ borderLeft: `2px solid ${col.theme.accent}` }}
                        >
                          {totalPages > 1 && (
                            <div
                              className="row items-center justify-between gap-2 rounded-lg px-2.5 py-1 text-xs"
                              style={{
                                background: col.theme.cardBg,
                                border: `1px solid ${col.theme.cardBorder}`,
                              }}
                            >
                              <button
                                type="button"
                                className="btn btn--secondary !h-6 !min-h-6 !px-2 !py-0 text-[0.72rem] font-bold tracking-tight"
                                aria-label={`Previous notes stack for ${col.subjectTitle} (mobile)`}
                                disabled={currentPage === 0}
                                onClick={() =>
                                  changeStackPage(col.key, currentPage - 1, totalPages, "prev")
                                }
                              >
                                {"<<"}
                              </button>
                              <span className="font-semibold">
                                {currentPage + 1} / {totalPages}
                              </span>
                              <button
                                type="button"
                                className="btn btn--secondary !h-6 !min-h-6 !px-2 !py-0 text-[0.72rem] font-bold tracking-tight"
                                aria-label={`Next notes stack for ${col.subjectTitle} (mobile)`}
                                disabled={currentPage >= totalPages - 1}
                                onClick={() =>
                                  changeStackPage(col.key, currentPage + 1, totalPages, "next")
                                }
                              >
                                {">>"}
                              </button>
                            </div>
                          )}
                          <div
                            key={`mob-${col.key}-${currentPage}`}
                            className={`stack gap-2 ${pageDir === "prev" ? "sc-stack-prev" : "sc-stack-next"}`}
                          >
                            {visibleEntries.map(({ moduleTitle, item }) => {
                              const title = item.generatedName ?? item.originalName;
                              return (
                                <div
                                  key={item.id}
                                  className="rounded-lg p-2.5"
                                  style={{
                                    background: col.theme.cardBg,
                                    border: `1px solid ${col.theme.cardBorder}`,
                                  }}
                                >
                                  <div className="row items-center justify-between gap-2">
                                    <strong className="text-sm truncate">{title}</strong>
                                    <div className="row items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        aria-label={`Play ${title}`}
                                        title="Open here"
                                        className="btn sc-btn-primary !h-7 !min-h-7 !w-8 !rounded-lg !p-0 inline-flex items-center justify-center"
                                        onClick={() => onPreview(item)}
                                      >
                                        <PlayIcon />
                                      </button>
                                      <button
                                        type="button"
                                        aria-label={`Download ${title} (mobile)`}
                                        title="Download file"
                                        className="btn btn--secondary !h-7 !min-h-7 !w-8 !rounded-lg !p-0 inline-flex items-center justify-center"
                                        onClick={() => onDownload(item)}
                                      >
                                        <DownloadIcon />
                                      </button>
                                    </div>
                                  </div>
                                  <div className="muted text-xs">
                                    {moduleTitle} · {formatBytes(item.sizeBytes)}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Classification Summary Strip (like diagram Key Summary) */}
      <div className="card row flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[0.8rem]">
        <strong>NOTES SUMMARY · {classNameTitle.toUpperCase()}</strong>
        <div className="row flex-wrap gap-3 muted">
          <span>Subjects: {columns.length}</span>
          <span>Modules: {totalModules}</span>
          <span>Total Notes: {resources.length}</span>
        </div>
      </div>
    </div>
  );
}
