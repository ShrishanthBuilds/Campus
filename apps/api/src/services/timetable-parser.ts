import type { ParsedClassTimetableEntry } from "../routes/classes/shared.js";

const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

interface OcrToken {
  readonly x1: number;
  readonly x2: number;
  readonly xc: number;
  readonly text: string;
}

interface TimeColumn {
  readonly index: number;
  readonly x1: number;
  readonly x2: number;
  readonly xc: number;
  readonly startMins: number;
  readonly endMins: number;
  readonly timeSlot: string;
  readonly isBreak: boolean;
}

interface LegendCourseInfo {
  readonly code: string;
  readonly title: string;
  readonly teacherName: string | null;
}

const COORD_TOKEN_RE = /\[x=(\d+(?:\.\d+)?)\.\.(\d+(?:\.\d+)?)%\]\s*([^\n|]+)/g;
const DAY_TOKEN_RE =
  /^(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)$/i;
const TIME_VALUE_RE = /\b(\d{1,2})[:.](\d{2})\s*(AM|PM)?\b/gi;
const FULL_TIME_RANGE_RE =
  /(\d{1,2})[:.](\d{2})\s*(AM|PM)?\s*(?:-|–|—|\bto\b)\s*(\d{1,2})[:.](\d{2})\s*(AM|PM)?/i;

function normalizeDayToken(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  if (!DAY_TOKEN_RE.test(cleaned)) return null;
  return DAY_NAMES.find((d) => d.toLowerCase().startsWith(cleaned.slice(0, 3))) ?? null;
}

function to24hMinutes(hourRaw: number, minRaw: number, meridiem?: string): number {
  let hour = hourRaw;
  const med = meridiem?.toLowerCase();
  if (med === "pm" && hour < 12) {
    hour += 12;
  } else if (med === "am" && hour === 12) {
    hour = 0;
  } else if (!med && hour >= 1 && hour <= 6) {
    hour += 12;
  }
  return hour * 60 + minRaw;
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function cleanScheduleTextFragment(raw: string): string {
  let text = raw
    .replace(/\[x=[\d.]+%\]\s*/gi, "")
    .replace(/^[\s.,~–—-]+|[\s.,~–—-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  // Separate common OCR run-together words in college timetables
  text = text
    .replace(/\bCLUB\s*ACTIVITY\b/gi, "Club Activity")
    .replace(/\bAICTE\s*ACTIVITY\b/gi, "AICTE Activity")
    .replace(/\bPLACEMENT\s*ACTIVITY\b/gi, "Placement Activity")
    .replace(/\bCommunity\s*Project\b/gi, "Community Project")
    .replace(/\bMENTORING\b/gi, "Mentoring")
    .replace(/\bLIBRARY\b/gi, "Library")
    .replace(/\bSPORTS\b/gi, "Sports")
    .replace(/\s*\/\s*/g, " / ")
    .replace(/([A-Za-z])([A-Z][a-z]{2,})/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();

  // Restore clean uppercase acronyms that should stay compact
  text = text
    .replace(/\bDD\s*&\s*CO\b/gi, "DD&CO")
    .replace(/\bAICTE\b/gi, "AICTE")
    .replace(/\bDSA\b/gi, "DSA")
    .replace(/\bAEC\b/gi, "AEC")
    .replace(/\bJAVA\b/gi, "JAVA")
    .replace(/\bOS\b/gi, "OS")
    .replace(/\bM3\b/gi, "M3");

  return text.replace(/^[-–—•.\s]+|[-–—•.\s]+$/g, "").trim();
}

function cleanStaffName(raw: string): string | null {
  const s = raw
    .replace(/\s+/g, " ")
    .replace(/^P[rx]o[bf][·.]?\s*[·•.]*\s*/i, "Prof. ")
    .replace(/^Prof\.\s*[·•.]+\s*/i, "Prof. ")
    .replace(/^Prof\s*\.?\s*([A-Z])/i, "Prof. $1")
    .replace(/Prof\.([A-Za-z])/g, "Prof. $1")
    .replace(/\bSincllu\.?/gi, "Sindhu ")
    .replace(/([a-z])([A-Z][a-z]+)/g, "$1 $2")
    .replace(/\b([A-Za-z]{2,})\.([A-Z])\b/g, "$1 $2")
    .replace(/\bProf\s+([A-Za-z])/g, "Prof. $1")
    .replace(/\s*\/\s*/g, " / ")
    .replace(/\s+/g, " ")
    .trim();
  if (!s || s.length < 3) return null;
  if (
    /^(?:MENTORS?|CLASSTEACHER|CLASS\s*TEACHER|NAME\s*OF\s*THE\s*STAFF)$/i.test(
      s.replace(/\s+/g, ""),
    )
  ) {
    return null;
  }
  return s.slice(0, 80);
}

function extractGlobalRoom(lines: readonly string[]): string | null {
  for (const line of lines.slice(0, 8)) {
    const cleaned = line.replace(/\[x=[\d.]+%\]\s*/gi, " ");
    const m = /ROOM\s*NO\s*[:\s-]*([A-Za-z0-9-]+(?:\s*[- ]\s*[A-Za-z0-9]+)?)/i.exec(cleaned);
    if (m?.[1]) {
      return m[1].replace(/\s+/g, "").slice(0, 40);
    }
  }
  return null;
}

function parseCoordinateLine(line: string): OcrToken[] {
  if (line.length > 4000) return [];
  const tokens: OcrToken[] = [];
  COORD_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = COORD_TOKEN_RE.exec(line)) !== null) {
    const x1 = Number(match[1]);
    const x2 = Number(match[2]);
    const text = (match[3] ?? "").trim();
    if (!Number.isFinite(x1) || !Number.isFinite(x2) || !text) continue;
    tokens.push({
      x1,
      x2,
      xc: (x1 + x2) / 2,
      text,
    });
  }
  return tokens.sort((a, b) => a.xc - b.xc);
}

function detectTimeColumnsFromCoordLines(tokenLines: readonly OcrToken[][]): {
  columns: TimeColumn[];
  headerEndIndex: number;
} {
  const headerLineIndices: number[] = [];
  for (let i = 0; i < Math.min(tokenLines.length, 10); i += 1) {
    const tokens = tokenLines[i]!;
    if (tokens.some((t) => normalizeDayToken(t.text) !== null)) break;
    let timeHits = 0;
    let hasDayTimeWord = false;
    for (const t of tokens) {
      TIME_VALUE_RE.lastIndex = 0;
      if (TIME_VALUE_RE.test(t.text)) timeHits += 1;
      if (/^(?:DAY\/?|TIME|TO)$/i.test(t.text.replace(/\s+/g, ""))) hasDayTimeWord = true;
    }
    if (timeHits >= 2 || (headerLineIndices.length > 0 && (hasDayTimeWord || timeHits >= 1))) {
      headerLineIndices.push(i);
    }
  }

  if (headerLineIndices.length === 0) {
    return { columns: [], headerEndIndex: -1 };
  }

  const headerEndIndex = headerLineIndices[headerLineIndices.length - 1]!;
  // Cluster all header time tokens into vertical columns by overlapping X range
  interface HeaderCluster {
    x1: number;
    x2: number;
    xc: number;
    items: Array<{ lineIdx: number; text: string }>;
  }
  const clusters: HeaderCluster[] = [];

  for (const lineIdx of headerLineIndices) {
    for (const tok of tokenLines[lineIdx]!) {
      if (/^(?:DAY\/?|TIME|TO)$/i.test(tok.text.replace(/\s+/g, ""))) continue;
      TIME_VALUE_RE.lastIndex = 0;
      if (!TIME_VALUE_RE.test(tok.text)) continue;

      let best: HeaderCluster | null = null;
      let bestDist = Infinity;
      for (const c of clusters) {
        // Two time tokens on the same line belong to separate columns
        if (c.items.some((it) => it.lineIdx === lineIdx)) continue;
        const strictOverlap = Math.min(tok.x2, c.x2) - Math.max(tok.x1, c.x1) > 0.5;
        const dist = Math.abs(tok.xc - c.xc);
        if ((strictOverlap || dist <= 2.2) && dist < bestDist) {
          best = c;
          bestDist = dist;
        }
      }
      if (best) {
        best.x1 = Math.min(best.x1, tok.x1);
        best.x2 = Math.max(best.x2, tok.x2);
        best.xc = (best.x1 + best.x2) / 2;
        best.items.push({ lineIdx, text: tok.text });
      } else {
        clusters.push({
          x1: tok.x1,
          x2: tok.x2,
          xc: tok.xc,
          items: [{ lineIdx, text: tok.text }],
        });
      }
    }
  }

  clusters.sort((a, b) => a.xc - b.xc);

  const columns: TimeColumn[] = [];
  for (const cluster of clusters) {
    cluster.items.sort((a, b) => a.lineIdx - b.lineIdx);
    const joined = cluster.items.map((it) => it.text).join(" - ");
    const times: Array<{ h: number; m: number; med?: string }> = [];
    TIME_VALUE_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = TIME_VALUE_RE.exec(joined)) !== null) {
      const h = Number(m[1]);
      const min = Number(m[2]);
      if (h >= 0 && h <= 23 && min >= 0 && min <= 59) {
        times.push({ h, m: min, ...(m[3] ? { med: m[3] } : {}) });
      }
    }
    if (times.length < 2) continue;
    const start = times[0]!;
    const end = times[times.length - 1]!;
    const startMins = to24hMinutes(start.h, start.m, start.med);
    let endMins = to24hMinutes(end.h, end.m, end.med);
    if (!start.med && !end.med && endMins <= startMins && endMins < 12 * 60) {
      endMins += 12 * 60;
    }
    if (endMins <= startMins || endMins > 24 * 60) continue;

    const slot = `${formatMinutes(startMins)}-${formatMinutes(endMins)}`;
    const dur = endMins - startMins;
    const isBreak =
      slot === "11:00-11:15" ||
      slot === "13:15-14:00" ||
      (dur <= 25 && startMins >= 10 * 60 && endMins <= 14 * 60 + 30) ||
      (dur <= 45 && startMins >= 12 * 60 + 45 && endMins <= 14 * 60 + 15);

    columns.push({
      index: columns.length,
      x1: cluster.x1,
      x2: cluster.x2,
      xc: cluster.xc,
      startMins,
      endMins,
      timeSlot: slot,
      isBreak,
    });
  }

  return { columns, headerEndIndex };
}

function parseLegendStaffLookup(
  tokenLines: readonly OcrToken[][],
  legendStartIdx: number,
): LegendCourseInfo[] {
  if (legendStartIdx < 0 || legendStartIdx >= tokenLines.length) return [];

  // Extract staff column (>= ~48% and < ~66% or matching "Prof."/"Dr.") and subject title (~25..50%)
  const records: LegendCourseInfo[] = [];
  let curCode = "";
  let curTitleParts: string[] = [];
  let curStaffParts: string[] = [];

  const flush = () => {
    const title = cleanScheduleTextFragment(curTitleParts.join(" "));
    const staff = cleanStaffName(curStaffParts.join(" "));
    if (title || staff) {
      records.push({
        code: curCode,
        title,
        teacherName: staff,
      });
    }
    curCode = "";
    curTitleParts = [];
    curStaffParts = [];
  };

  for (let i = legendStartIdx + 1; i < tokenLines.length; i += 1) {
    const tokens = tokenLines[i]!;
    if (
      tokens.some((t) =>
        /^(?:COURE|COURSE|NAMEOFTHESUBJECT|NAMEOFTHESTAFF)$/i.test(t.text.replace(/\s+/g, "")),
      )
    ) {
      continue;
    }

    const rowCodeTok = tokens.find((t) => t.x1 >= 16 && t.x2 <= 27 && /\d/.test(t.text));
    const titleToks = tokens.filter((t) => t.xc >= 25 && t.xc < 50);
    const staffToks = tokens.filter((t) => t.xc >= 49 && t.xc <= 66);

    const hasStaffHeader = staffToks.some((t) => /prof|dr\.?/i.test(t.text));
    if (rowCodeTok || (hasStaffHeader && (curStaffParts.length > 0 || curTitleParts.length > 0))) {
      if (curTitleParts.length > 0 || curStaffParts.length > 0) {
        flush();
      }
      if (rowCodeTok) {
        curCode = rowCodeTok.text.replace(/\s+/g, "").toUpperCase();
      }
    }

    for (const t of titleToks) {
      const cleaned = t.text.replace(/\([0-9:-]{5,}\)/g, "").trim();
      if (cleaned) curTitleParts.push(cleaned);
    }
    for (const t of staffToks) {
      if (/^(?:MENTORS?|CLASSTEACHER)$/i.test(t.text.replace(/\s+/g, ""))) continue;
      curStaffParts.push(t.text);
    }
  }
  flush();

  return records;
}

function matchTeacherFromLegend(
  subject: string,
  legend: readonly LegendCourseInfo[],
): string | null {
  if (legend.length === 0) return null;
  const sLower = subject.toLowerCase();
  const checks: Array<{ test: RegExp; matchTitle: RegExp }> = [
    { test: /\bm3\b/i, matchTitle: /probability|statistics|math/i },
    { test: /\bdd\s*&\s*co\b/i, matchTitle: /digital\s*design|computer\s*org/i },
    { test: /\bjava\b/i, matchTitle: /\bjava\b|object\s*oriented/i },
    { test: /\bos\b/i, matchTitle: /operating\s*system/i },
    { test: /\bdsa\b/i, matchTitle: /data\s*structures/i },
    { test: /\baec\b|project\s*management/i, matchTitle: /project\s*management|\bgit\b/i },
    { test: /community\s*project/i, matchTitle: /community\s*project|societal/i },
    { test: /\bsports\b|\bpe\b|physical\s*education/i, matchTitle: /physical\s*education|sports/i },
  ];

  for (const rule of checks) {
    if (rule.test.test(sLower)) {
      const found = legend.find((item) => rule.matchTitle.test(item.title));
      if (found?.teacherName) return found.teacherName;
    }
  }
  return null;
}

function findCoveredColumns(tok: OcrToken, allColumns: readonly TimeColumn[]): TimeColumn[] {
  const periodCols = allColumns.filter((c) => !c.isBreak);
  const covered = periodCols.filter((col) => {
    const colCenterInTok = col.xc >= tok.x1 - 2.5 && col.xc <= tok.x2 + 2.5;
    const overlapLeft = Math.max(tok.x1, col.x1);
    const overlapRight = Math.min(tok.x2, col.x2);
    const overlapWidth = Math.max(0, overlapRight - overlapLeft);
    const colWidth = Math.max(1, col.x2 - col.x1);
    return colCenterInTok || overlapWidth >= colWidth * 0.4;
  });

  if (covered.length > 0) {
    return covered;
  }

  // Nearest period column fallback if slightly offset
  let nearest: TimeColumn | null = null;
  let nearestDist = Infinity;
  for (const col of periodCols) {
    const dist = Math.abs(tok.xc - col.xc);
    if (dist < nearestDist) {
      nearestDist = dist;
      nearest = col;
    }
  }
  return nearest && nearestDist <= 6.5 ? [nearest] : [];
}

function parseCoordinateGridTimetable(lines: readonly string[]): ParsedClassTimetableEntry[] {
  const tokenLines = lines.map(parseCoordinateLine);
  const { columns, headerEndIndex } = detectTimeColumnsFromCoordLines(tokenLines);
  if (columns.length < 3 || headerEndIndex < 0) return [];

  const firstTimeX1 = columns[0]!.x1;
  const breakCols = columns.filter((c) => c.isBreak);
  const globalRoom = extractGlobalRoom(lines);

  let legendStartIdx = tokenLines.length;
  for (let i = headerEndIndex + 1; i < tokenLines.length; i += 1) {
    const joined = tokenLines[i]!.map((t) => t.text)
      .join(" ")
      .replace(/\s+/g, "")
      .toUpperCase();
    if (
      joined.includes("COURECODE") ||
      joined.includes("COURSECODE") ||
      joined.includes("NAMEOFTHESUBJECT") ||
      joined.includes("NAMEOFTHESTAFF")
    ) {
      legendStartIdx = i;
      break;
    }
  }

  const legend = parseLegendStaffLookup(tokenLines, legendStartIdx);

  // Locate day anchor lines in body
  interface BandToken extends OcrToken {
    readonly lineIdx: number;
  }
  interface DayBand {
    day: string;
    lineIdx: number;
    tokens: BandToken[];
  }
  const dayBands: DayBand[] = [];
  const orphanBodyLines: Array<{ lineIdx: number; tokens: OcrToken[] }> = [];

  for (let i = headerEndIndex + 1; i < legendStartIdx; i += 1) {
    const toks = tokenLines[i]!;
    if (toks.length === 0) continue;

    // Day token lies in left column (< firstTimeX1)
    const dayTok = toks.find((t) => t.xc < firstTimeX1 + 1.0 && normalizeDayToken(t.text) !== null);
    const bodyToks = toks.filter((t) => {
      if (dayTok && t === dayTok) return false;
      // Exclude break column vertical single letters ("T","E","A","B","R","K","L","U","N","C","H")
      const cleanOne = t.text.replace(/[^A-Za-z]/g, "");
      if (cleanOne.length <= 1 && breakCols.some((bc) => Math.abs(t.xc - bc.xc) <= 3.5)) {
        return false;
      }
      if (cleanOne.length <= 1 && /^[TEABRKUNCH]$/i.test(cleanOne)) {
        return false;
      }
      return true;
    });

    if (dayTok) {
      const day = normalizeDayToken(dayTok.text)!;
      dayBands.push({
        day,
        lineIdx: i,
        tokens: bodyToks.map((t) => ({ ...t, lineIdx: i })),
      });
    } else if (bodyToks.length > 0) {
      orphanBodyLines.push({ lineIdx: i, tokens: bodyToks });
    }
  }

  if (dayBands.length === 0) return [];

  // Attach wrapped orphan lines to the right day band
  for (const orphan of orphanBodyLines) {
    const prevBand = [...dayBands].reverse().find((b) => b.lineIdx < orphan.lineIdx) ?? null;
    const nextBand = dayBands.find((b) => b.lineIdx > orphan.lineIdx) ?? null;

    for (const tok of orphan.tokens) {
      const bandedTok: BandToken = { ...tok, lineIdx: orphan.lineIdx };
      const isTrailingNote = /^\(/.test(tok.text.trim()) || /^ACTIVITY$/i.test(tok.text.trim());
      if (isTrailingNote && prevBand) {
        prevBand.tokens.push(bandedTok);
        continue;
      }

      const overlapsCol = (band: DayBand | null) =>
        band?.tokens.some((bt) => bt.x1 <= tok.x2 + 2 && bt.x2 >= tok.x1 - 2) ?? false;

      if (
        nextBand &&
        overlapsCol(nextBand) &&
        (tok.text.trim().startsWith("-") || overlapsCol(prevBand))
      ) {
        nextBand.tokens.push(bandedTok);
      } else if (
        prevBand &&
        (!nextBand ||
          Math.abs(orphan.lineIdx - prevBand.lineIdx) <=
            Math.abs(nextBand.lineIdx - orphan.lineIdx))
      ) {
        prevBand.tokens.push(bandedTok);
      } else if (nextBand) {
        nextBand.tokens.push(bandedTok);
      }
    }
  }

  // Group tokens per day band into merged time-column spans
  const results: ParsedClassTimetableEntry[] = [];
  const seen = new Set<string>();

  for (const band of dayBands) {
    band.tokens.sort((a, b) => a.lineIdx - b.lineIdx || a.xc - b.xc);
    // Group vertically wrapped tokens aligned on the same column center (never merge two tokens from the same line!)
    interface CellGroup {
      x1: number;
      x2: number;
      xc: number;
      lineSet: Set<number>;
      parts: string[];
    }
    const groups: CellGroup[] = [];
    for (const tok of band.tokens) {
      const target = groups.find(
        (g) =>
          !g.lineSet.has(tok.lineIdx) &&
          (Math.abs(g.xc - tok.xc) <= 2.5 ||
            (Math.min(g.x2, tok.x2) - Math.max(g.x1, tok.x1) > 1.5 &&
              Math.abs(g.xc - tok.xc) <= 4.5)),
      );
      if (target) {
        target.x1 = Math.min(target.x1, tok.x1);
        target.x2 = Math.max(target.x2, tok.x2);
        target.xc = (target.x1 + target.x2) / 2;
        target.lineSet.add(tok.lineIdx);
        target.parts.push(tok.text);
      } else {
        groups.push({
          x1: tok.x1,
          x2: tok.x2,
          xc: tok.xc,
          lineSet: new Set([tok.lineIdx]),
          parts: [tok.text],
        });
      }
    }

    groups.sort((a, b) => a.xc - b.xc);

    for (const g of groups) {
      const rawJoined = g.parts
        .map((p) => p.replace(/^[\s.,-]+|[\s.,-]+$/g, "").trim())
        .filter(Boolean)
        .join(" ");
      const subject = cleanScheduleTextFragment(rawJoined);
      if (!subject || subject.length <= 1) continue;

      const matchedCols = findCoveredColumns(
        { x1: g.x1, x2: g.x2, xc: g.xc, text: subject },
        columns,
      );
      if (matchedCols.length === 0) continue;

      const firstCol = matchedCols[0]!;
      const lastCol = matchedCols[matchedCols.length - 1]!;
      const timeSlot = `${formatMinutes(firstCol.startMins)}-${formatMinutes(lastCol.endMins)}`;
      const dedupeKey = `${band.day}|${timeSlot}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const teacherName = matchTeacherFromLegend(subject, legend);
      results.push({
        day: band.day,
        timeSlot,
        subject: subject.slice(0, 120),
        room: globalRoom,
        teacherName,
      });
    }
  }

  return results.slice(0, 120);
}

function parsePipeOrTabTable(lines: readonly string[]): ParsedClassTimetableEntry[] {
  const splitRows = lines.map((l) =>
    l
      .split(/\t|\|/)
      .map((c) => c.trim())
      .filter((c) => c.length > 0),
  );
  // Look for a header row containing >= 2 time ranges across columns
  let headerRowIdx = -1;
  let timeCols: string[] = [];
  for (let i = 0; i < Math.min(splitRows.length, 6); i += 1) {
    const cells = splitRows[i]!;
    const times = cells.map((c) => {
      const m = FULL_TIME_RANGE_RE.exec(c);
      if (!m) return null;
      const sh = Number(m[1]);
      const sm = Number(m[2]);
      const eh = Number(m[4]);
      const em = Number(m[5]);
      if (sh < 0 || sh > 23 || eh < 0 || eh > 23 || sm < 0 || sm > 59 || em < 0 || em > 59) {
        return null;
      }
      const start = to24hMinutes(sh, sm, m[3]);
      let end = to24hMinutes(eh, em, m[6]);
      if (!m[3] && !m[6] && end <= start && end < 12 * 60) end += 12 * 60;
      if (end <= start || end > 24 * 60) return null;
      return `${formatMinutes(start)}-${formatMinutes(end)}`;
    });
    if (times.filter(Boolean).length >= 2) {
      headerRowIdx = i;
      timeCols = times.map((t) => t ?? "");
      break;
    }
  }
  if (headerRowIdx < 0) return [];

  const out: ParsedClassTimetableEntry[] = [];
  const seen = new Set<string>();
  for (let i = headerRowIdx + 1; i < splitRows.length; i += 1) {
    const row = splitRows[i]!;
    const day = row[0] ? normalizeDayToken(row[0]) : null;
    if (!day) continue;
    for (let colIdx = 1; colIdx < Math.min(row.length, timeCols.length); colIdx += 1) {
      const timeSlot = timeCols[colIdx];
      const rawSubject = row[colIdx];
      if (!timeSlot || !rawSubject) continue;
      if (/^(?:tea\s*break|lunch\s*break|break|recess|-+)$/i.test(rawSubject)) continue;
      const subject = cleanScheduleTextFragment(rawSubject);
      if (!subject) continue;
      const key = `${day}|${timeSlot}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        day,
        timeSlot,
        subject: subject.slice(0, 120),
        room: null,
        teacherName: null,
      });
    }
  }
  return out.slice(0, 120);
}

export function parseStructuredTimetableText(text: string): ParsedClassTimetableEntry[] {
  const rawLines = text
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2000);
  if (rawLines.length === 0) return [];

  // 1. Coordinate-tagged RapidOCR grid table
  if (rawLines.some((l) => l.includes("[x="))) {
    const coordEntries = parseCoordinateGridTimetable(rawLines);
    if (coordEntries.length > 0) {
      return coordEntries;
    }
  }

  // 2. Plain pipe/tab delimited timetable grid (e.g. DOCX/XLSX table)
  if (rawLines.some((l) => l.includes("|") || l.includes("\t"))) {
    const tableEntries = parsePipeOrTabTable(rawLines);
    if (tableEntries.length > 0) {
      return tableEntries;
    }
  }

  // 3. Fallback line-by-line schedule format (e.g. "Monday 09:00-10:00 Algorithms, Room 101")
  const entries: ParsedClassTimetableEntry[] = [];
  const normalized = text.replace(/\[x=[\d.]+%\]\s*/gi, "").replace(/\r/g, "\n");
  const lines = normalized
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 3 && l.length <= 1000)
    .slice(0, 2000);

  const dayRegex =
    /\b(mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;
  const seenFallback = new Set<string>();

  for (const line of lines) {
    const dayMatch = line.match(dayRegex);
    const timeMatch = FULL_TIME_RANGE_RE.exec(line);
    if (!dayMatch || !timeMatch) continue;

    const sh = Number(timeMatch[1]);
    const sm = Number(timeMatch[2]);
    const eh = Number(timeMatch[4]);
    const em = Number(timeMatch[5]);
    if (sh < 0 || sh > 23 || eh < 0 || eh > 23 || sm < 0 || sm > 59 || em < 0 || em > 59) {
      continue;
    }

    const rawDay = dayMatch[1]!.toLowerCase();
    const fullDay =
      DAY_NAMES.find((d) => d.toLowerCase().startsWith(rawDay.slice(0, 3))) ?? "Monday";
    const startMins = to24hMinutes(sh, sm, timeMatch[3]);
    let endMins = to24hMinutes(eh, em, timeMatch[6]);
    if (!timeMatch[3] && !timeMatch[6] && endMins <= startMins && endMins < 12 * 60) {
      endMins += 12 * 60;
    }
    if (endMins <= startMins || endMins > 24 * 60) continue;
    const timeSlot = `${formatMinutes(startMins)}-${formatMinutes(endMins)}`;

    const remainder = line
      .replace(dayRegex, "")
      .replace(FULL_TIME_RANGE_RE, "")
      .replace(/^[\s|,:;-]+|[\s|,:;-]+$/g, "")
      .trim();
    if (!remainder) continue;

    const parts = remainder
      .split(/\s*[|,-]\s*/)
      .map((p) => p.trim())
      .filter(Boolean);
    const subject = cleanScheduleTextFragment(parts[0] ?? remainder);
    if (!subject || /^\d{1,2}[:.]\d{2}\s*(?:AM|PM)?$/i.test(subject)) continue;
    const dedupeKey = `${fullDay}|${timeSlot}|${subject.toLowerCase()}`;
    if (seenFallback.has(dedupeKey)) continue;
    seenFallback.add(dedupeKey);
    const room = parts.find((p) => /^(?:room|lt|lh|lab|r)[-:\s]*\w+|\d{3}$/i.test(p)) ?? null;
    const teacherName = parts.find((p) => p !== parts[0] && p !== room && p.length > 2) ?? null;

    entries.push({
      day: fullDay,
      timeSlot,
      subject: subject.slice(0, 120),
      room: room ? room.slice(0, 40) : null,
      teacherName: teacherName ? teacherName.slice(0, 80) : null,
    });
  }

  return entries.slice(0, 120);
}
