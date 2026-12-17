"""Safe in-process document content extractors (D6 / ADR-0014).

Supports PDF (page-bounded via pypdf), DOCX, XLSX, PPTX, and plain text.
Images are routed to the OCR/vision adapter when no embedded text exists.
Corrupted or encrypted files raise ``ExtractionError`` with a clear reason.
"""

from __future__ import annotations

import base64
import contextlib
import io
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from dataclasses import dataclass
from typing import Any

from docx import Document as DocxDocument
from openpyxl import load_workbook
from PIL import Image
from pptx import Presentation
from pypdf import PdfReader

from app.config import get_settings
from app.schemas import UploadKind


class ExtractionError(Exception):
    """Raised when a file cannot be safely parsed or is corrupted."""

    def __init__(self, reason: str, message: str) -> None:
        super().__init__(message)
        self.reason = reason
        self.message = message


@dataclass(frozen=True)
class ExtractionResult:
    """Extracted text plus pagination metadata."""

    text: str
    pages_extracted: int
    total_pages: int | None
    has_more_pages: bool


def extract_pdf_pages(data: bytes, start_page: int = 0, max_pages: int = 3) -> ExtractionResult:
    """Extract text from a bounded range of PDF pages (0-indexed)."""

    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted:
            raise ExtractionError(
                "encrypted_pdf",
                "The uploaded PDF is password-protected and cannot be analyzed.",
            )
        total_pages = len(reader.pages)
        if total_pages == 0:
            raise ExtractionError("empty_pdf", "The uploaded PDF has no pages.")
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError(
            "corrupted_file",
            "The PDF structure is invalid or corrupted.",
        ) from exc

    end_page = min(total_pages, start_page + max_pages)
    chunks: list[str] = []
    for index in range(start_page, end_page):
        page_text = reader.pages[index].extract_text() or ""
        cleaned = page_text.strip()
        if cleaned:
            chunks.append(f"--- Page {index + 1} ---\n{cleaned}")

    return ExtractionResult(
        text="\n\n".join(chunks),
        pages_extracted=max(0, end_page - start_page),
        total_pages=total_pages,
        has_more_pages=end_page < total_pages,
    )


MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024
MAX_ZIP_ENTRIES = 5000
MAX_PPTX_SLIDES = 50


def _assert_safe_zip_archive(data: bytes) -> None:
    """Reject ZIP-based Office archives that exceed safe entry or uncompressed size limits."""

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if len(infos) > MAX_ZIP_ENTRIES:
                raise ExtractionError(
                    "unsafe_file",
                    "The document archive contains too many entries to process safely.",
                )
            total_uncompressed = 0
            for info in infos:
                total_uncompressed += max(0, info.file_size)
                if total_uncompressed > MAX_ZIP_UNCOMPRESSED_BYTES:
                    raise ExtractionError(
                        "unsafe_file",
                        "The document expands beyond the maximum allowed size.",
                    )
    except ExtractionError:
        raise
    except Exception as exc:
        raise ExtractionError(
            "corrupted_file",
            "The Office document archive is invalid or corrupted.",
        ) from exc


def extract_docx(data: bytes) -> ExtractionResult:
    """Extract paragraph and table text from a DOCX file."""

    _assert_safe_zip_archive(data)
    try:
        doc = DocxDocument(io.BytesIO(data))
        parts: list[str] = [p.text.strip() for p in doc.paragraphs if p.text.strip()]
        for table in doc.tables:
            for row in table.rows:
                cells = [c.text.strip() for c in row.cells if c.text.strip()]
                if cells:
                    parts.append(" | ".join(cells))
        text = "\n".join(parts)
        return ExtractionResult(text=text, pages_extracted=1, total_pages=1, has_more_pages=False)
    except Exception as exc:
        raise ExtractionError("corrupted_file", "The DOCX file is invalid or corrupted.") from exc


def extract_xlsx(data: bytes) -> ExtractionResult:
    """Extract cell text from an XLSX workbook (bounded to first 50 rows per sheet)."""

    _assert_safe_zip_archive(data)
    try:
        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        parts: list[str] = []
        for sheet in wb.worksheets[:10]:
            parts.append(f"--- Sheet: {sheet.title} ---")
            for row_idx, row in enumerate(sheet.iter_rows(values_only=True)):
                if row_idx >= 50:
                    break
                values = [str(v).strip() for v in row if v is not None and str(v).strip()]
                if values:
                    parts.append(" | ".join(values))
        wb.close()
        return ExtractionResult(
            text="\n".join(parts),
            pages_extracted=1,
            total_pages=1,
            has_more_pages=False,
        )
    except Exception as exc:
        raise ExtractionError("corrupted_file", "The XLSX file is invalid or corrupted.") from exc


def extract_pptx(data: bytes) -> ExtractionResult:
    """Extract slide text from a PPTX presentation."""

    _assert_safe_zip_archive(data)
    try:
        prs = Presentation(io.BytesIO(data))
        parts: list[str] = []
        for idx, slide in enumerate(prs.slides):
            if idx >= MAX_PPTX_SLIDES:
                break
            slide_texts: list[str] = []
            for shape in slide.shapes:
                if shape.has_text_frame:
                    txt = shape.text_frame.text.strip()
                    if txt:
                        slide_texts.append(txt)
            if slide_texts:
                parts.append(f"--- Slide {idx + 1} ---\n" + "\n".join(slide_texts))
        total = len(prs.slides)
        return ExtractionResult(
            text="\n\n".join(parts),
            pages_extracted=total,
            total_pages=total,
            has_more_pages=False,
        )
    except Exception as exc:
        raise ExtractionError("corrupted_file", "The PPTX file is invalid or corrupted.") from exc


def extract_text(data: bytes) -> ExtractionResult:
    """Decode plain text / markdown / CSV safely."""

    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("latin-1", errors="replace")
    return ExtractionResult(
        text=text.strip(), pages_extracted=1, total_pages=1, has_more_pages=False
    )


_RAPID_OCR_INSTANCE: Any = None
_RAPID_OCR_INIT_FAILED = False


def _get_rapid_ocr() -> Any | None:
    """Lazily initialize RapidOCR once per process when rapidocr_onnxruntime is installed."""
    global _RAPID_OCR_INSTANCE, _RAPID_OCR_INIT_FAILED
    if _RAPID_OCR_INIT_FAILED:
        return None
    if _RAPID_OCR_INSTANCE is not None:
        return _RAPID_OCR_INSTANCE
    try:
        from rapidocr_onnxruntime import RapidOCR  # type: ignore[import-untyped]

        _RAPID_OCR_INSTANCE = RapidOCR(use_cls=False)
        return _RAPID_OCR_INSTANCE
    except Exception:
        _RAPID_OCR_INIT_FAILED = True
        return None


def _run_rapidocr_on_image_bytes(image_bytes: bytes) -> str:
    """Extract layout-preserving OCR lines with X-column coordinates using RapidOCR."""
    ocr = _get_rapid_ocr()
    if ocr is None:
        return ""
    try:
        import numpy as np

        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")
            w0, h0 = rgb.size
            scale = 2 if max(w0, h0) < 1800 else 1
            if scale > 1:
                rgb = rgb.resize((w0 * scale, h0 * scale), Image.Resampling.LANCZOS)
            width = float(rgb.width)
            arr = np.array(rgb)
        raw_result, _ = ocr(arr, use_cls=False)
    except Exception:
        return ""

    if not raw_result:
        return ""

    boxes: list[tuple[float, float, float, float, str]] = []
    for item in raw_result:
        if not item or len(item) < 2:
            continue
        quad, text = item[0], str(item[1]).strip()
        if not text:
            continue
        xs = [float(p[0]) for p in quad]
        ys = [float(p[1]) for p in quad]
        x1, x2, y1, y2 = min(xs), max(xs), min(ys), max(ys)
        cy = (y1 + y2) / 2.0
        boxes.append((cy, x1, x2, max(1.0, y2 - y1), text))

    if not boxes:
        return ""

    boxes.sort(key=lambda b: (b[0], b[1]))
    rows: list[list[tuple[float, float, float, float, str]]] = []
    for b in boxes:
        if not rows or abs(b[0] - rows[-1][0][0]) > max(14.0, b[3] * 0.72):
            rows.append([b])
        else:
            rows[-1].append(b)

    lines: list[str] = []
    for row in rows:
        row.sort(key=lambda b: b[1])
        parts = [
            f"[x={round((b[1] / width) * 100)}..{round((b[2] / width) * 100)}%] {b[4]}" for b in row
        ]
        lines.append(" | ".join(parts))
    return "\n".join(lines).strip()


def _run_tesseract_ocr(image_bytes: bytes) -> str:
    """Run local Tesseract OCR on image bytes when available."""
    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return ""
    try:
        with Image.open(io.BytesIO(image_bytes)) as img:
            rgb = img.convert("RGB")
            buf = io.BytesIO()
            rgb.save(buf, format="PNG")
            png_bytes = buf.getvalue()
    except Exception:
        return ""

    tmp_path = ""
    try:
        with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tmp:
            tmp.write(png_bytes)
            tmp_path = tmp.name
        proc = subprocess.run(
            [tesseract_bin, tmp_path, "stdout", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        return proc.stdout.strip() if proc.returncode == 0 else ""
    except Exception:
        return ""
    finally:
        if tmp_path and os.path.exists(tmp_path):
            with contextlib.suppress(OSError):
                os.unlink(tmp_path)


def _run_ocr_on_image_bytes(image_bytes: bytes) -> str:
    """Run local OCR (RapidOCR primary, Tesseract fallback) when OCR_ENGINE is enabled."""
    settings = get_settings()
    engine = (settings.ocr_engine or "").strip().lower()
    if engine in {"none", "off", "disabled"}:
        return ""
    if engine != "tesseract":
        rapid_text = _run_rapidocr_on_image_bytes(image_bytes)
        if rapid_text:
            return rapid_text
    return _run_tesseract_ocr(image_bytes)


def extract_pdf_first_image_b64(data: bytes, max_pages: int = 3) -> tuple[str, str] | None:
    """Return base64 PNG/JPEG data and mime type of the first embedded PDF image, if any."""
    try:
        reader = PdfReader(io.BytesIO(data))
        for page in reader.pages[:max_pages]:
            images = getattr(page, "images", None) or []
            for img_file in images:
                raw = getattr(img_file, "data", b"")
                if not raw:
                    continue
                name = str(getattr(img_file, "name", "")).lower()
                mime = "image/png" if name.endswith(".png") else "image/jpeg"
                return base64.b64encode(raw).decode("ascii"), mime
    except Exception:
        return None
    return None


def _extract_legacy_ole2_text(data: bytes) -> ExtractionResult:
    """Extract readable ASCII and UTF-16LE text runs from legacy .doc/.xls/.ppt OLE2 binaries."""
    if not data.startswith(b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"):
        return ExtractionResult(text="", pages_extracted=0, total_pages=None, has_more_pages=False)

    segments: list[str] = []
    # UTF-16LE strings commonly used in Word/PowerPoint/Excel binary streams
    try:
        utf16_raw = data.decode("utf-16-le", errors="ignore")
        for match in re.finditer(r"[A-Za-z0-9][A-Za-z0-9 ,.;:!?()/_\-\n]{5,}", utf16_raw):
            cleaned = " ".join(match.group(0).split())
            if len(cleaned) >= 6:
                segments.append(cleaned)
    except Exception:
        pass

    # Fallback ASCII printable sequences
    ascii_raw = data.decode("latin-1", errors="ignore")
    for match in re.finditer(r"[A-Za-z0-9][A-Za-z0-9 ,.;:!?()/_\-]{7,}", ascii_raw):
        cleaned = " ".join(match.group(0).split())
        if len(cleaned) >= 8 and not cleaned.startswith(
            ("Root Entry", "WordDocument", "SummaryInfo")
        ):
            segments.append(cleaned)

    deduped: list[str] = []
    seen: set[str] = set()
    for seg in segments:
        key = seg.lower()
        if key not in seen:
            seen.add(key)
            deduped.append(seg)
    combined = "\n".join(deduped[:150]).strip()
    return ExtractionResult(
        text=combined,
        pages_extracted=1 if combined else 0,
        total_pages=1 if combined else None,
        has_more_pages=False,
    )


def extract_document(
    data: bytes,
    kind: UploadKind,
    filename: str,
    start_page: int = 0,
    max_pages: int = 3,
) -> ExtractionResult:
    """Dispatch extraction by validated upload kind."""

    lower_name = filename.lower()
    if kind == "pdf":
        result = extract_pdf_pages(data, start_page=start_page, max_pages=max_pages)
        if not result.text.strip():
            # Attempt local OCR on embedded page images for scanned PDFs when available
            try:
                reader = PdfReader(io.BytesIO(data))
                ocr_chunks: list[str] = []
                end_page = min(len(reader.pages), start_page + max_pages)
                for idx in range(start_page, end_page):
                    for img_file in getattr(reader.pages[idx], "images", None) or []:
                        ocr_text = _run_ocr_on_image_bytes(getattr(img_file, "data", b""))
                        if ocr_text:
                            ocr_chunks.append(f"--- Page {idx + 1} (OCR) ---\n{ocr_text}")
                if ocr_chunks:
                    return ExtractionResult(
                        text="\n\n".join(ocr_chunks),
                        pages_extracted=result.pages_extracted,
                        total_pages=result.total_pages,
                        has_more_pages=result.has_more_pages,
                    )
            except Exception:
                pass
        return result
    if kind == "word_document" and lower_name.endswith(".docx"):
        return extract_docx(data)
    if kind == "spreadsheet" and lower_name.endswith(".xlsx"):
        return extract_xlsx(data)
    if kind == "presentation" and lower_name.endswith(".pptx"):
        return extract_pptx(data)
    if kind == "text":
        return extract_text(data)
    if kind == "image":
        ocr_text = _run_ocr_on_image_bytes(data)
        return ExtractionResult(
            text=ocr_text,
            pages_extracted=1,
            total_pages=1,
            has_more_pages=False,
        )

    # Legacy OLE2 (.doc/.xls/.ppt) fallback extractor
    return _extract_legacy_ole2_text(data)
