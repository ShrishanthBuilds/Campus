"""SmartCampus AI — AI understanding service.

Performs document content extraction (first 3 PDF pages initially, expanding
when needed), classification, subject detection, filename generation, and event
understanding. Never touches the database (ADR-0004).
"""

from __future__ import annotations

import base64
import binascii
import hmac
import ipaddress
import logging
import socket
import time
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.analyzer import (
    AiProviderAdapter,
    AiProviderError,
    AnthropicAiProviderAdapter,
    GeminiAiProviderAdapter,
    OpenAiCompatibleAiProviderAdapter,
    UnconfiguredAiProviderAdapter,
    analyze_document_with_adapter,
)
from app.config import get_settings
from app.extractors import ExtractionError, extract_document
from app.schemas import (
    AnalyzeDocumentRequest,
    AnalyzeDocumentResponse,
    HealthPayload,
    RuntimeProviderConfig,
    UploadKind,
)

SERVICE_NAME = "ai-service"
VERSION = "0.1.0"

logger = logging.getLogger("smartcampus.ai")

app = FastAPI(
    title="SmartCampus AI Service",
    version=VERSION,
    description="AI understanding for SmartCampus AI.",
)

_started_at = time.monotonic()

_BLOCKED_HOST_SUFFIXES = (".localhost", ".local", ".internal", ".home.arpa")


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    _request: Request,
    exc: RequestValidationError,
) -> JSONResponse:
    """Return validation errors without echoing sensitive request inputs (keys, payloads)."""
    sanitized_errors = [
        {
            "type": err.get("type", "validation_error"),
            "loc": err.get("loc", ()),
            "msg": err.get("msg", "Invalid request field"),
        }
        for err in exc.errors()
    ]
    return JSONResponse(status_code=422, content={"detail": sanitized_errors})


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, exc: Exception) -> JSONResponse:
    """Prevent raw Python tracebacks or secrets from leaking in 500 responses."""
    logger.error("Unhandled exception in AI service: %s", type(exc).__name__)
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


def verify_internal_token(
    x_internal_token: str | None = Header(default=None, alias="X-Internal-Token"),
) -> None:
    """Require a shared internal secret on protected AI endpoints."""
    settings = get_settings()
    expected = settings.ai_internal_token
    if not expected or not expected.strip():
        if settings.node_env.strip().lower() != "development":
            raise HTTPException(
                status_code=403,
                detail="AI_INTERNAL_TOKEN is required in non-development environments",
            )
        return
    if not x_internal_token or not hmac.compare_digest(
        x_internal_token.encode("utf-8"),
        expected.encode("utf-8"),
    ):
        raise HTTPException(status_code=401, detail="Invalid or missing internal token")


def _is_disallowed_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """Return True if an IP address is non-public (including IPv4-mapped IPv6 addresses)."""
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        return _is_disallowed_ip(ip.ipv4_mapped)
    return (
        not ip.is_global
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _validate_runtime_base_url(base_url: str | None) -> None:
    """Block non-HTTPS or private/loopback/link-local runtime provider URLs (SSRF)."""
    if not base_url:
        return
    parsed = urlparse(base_url)
    if parsed.scheme != "https" or not parsed.hostname:
        raise HTTPException(status_code=400, detail="runtime_provider.base_url must use https")
    if parsed.username is not None or parsed.password is not None:
        raise HTTPException(
            status_code=400,
            detail="runtime_provider.base_url must not contain credentials",
        )
    host = parsed.hostname.lower().rstrip(".")
    if not host or host == "localhost" or host.endswith(_BLOCKED_HOST_SUFFIXES):
        raise HTTPException(status_code=400, detail="runtime_provider.base_url host is not allowed")
    try:
        ip = ipaddress.ip_address(host)
    except ValueError:
        ip = None
    if ip is not None:
        if _is_disallowed_ip(ip):
            raise HTTPException(
                status_code=400,
                detail="runtime_provider.base_url IP address is not allowed",
            )
        return

    try:
        port = parsed.port or 443
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail="runtime_provider.base_url port is invalid",
        ) from exc

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError:
        return
    for info in infos:
        raw_addr = info[4][0]
        try:
            resolved_ip = ipaddress.ip_address(raw_addr)
        except ValueError:
            continue
        if _is_disallowed_ip(resolved_ip):
            raise HTTPException(
                status_code=400,
                detail="runtime_provider.base_url resolves to a disallowed IP address",
            )


def _decode_bounded_base64(content_base64: str) -> bytes:
    """Decode base64 payload while enforcing AI_MAX_PAYLOAD_BYTES."""
    max_bytes = max(1, get_settings().ai_max_payload_bytes)
    max_b64_len = ((max_bytes + 2) // 3) * 4 + 4
    if len(content_base64) > max_b64_len:
        raise HTTPException(status_code=413, detail="Document payload exceeds maximum allowed size")
    try:
        raw_bytes = base64.b64decode(content_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(status_code=400, detail="Invalid base64 document payload") from exc
    if len(raw_bytes) > max_bytes:
        raise HTTPException(status_code=413, detail="Document payload exceeds maximum allowed size")
    return raw_bytes


def get_ai_adapter(runtime: RuntimeProviderConfig | None = None) -> AiProviderAdapter:
    """Build the configured AI provider adapter from Admin runtime config or env fallback."""

    settings = get_settings()
    if runtime is not None:
        _validate_runtime_base_url(runtime.base_url)
        pt = runtime.provider_type.strip().lower()
        if (
            pt == "ollama"
            and not runtime.base_url
            and settings.node_env.strip().lower() != "development"
        ):
            raise HTTPException(
                status_code=400,
                detail="Local Ollama provider is not allowed in non-development environments",
            )
        if pt == "gemini":
            return GeminiAiProviderAdapter(api_key=runtime.api_key, model=runtime.model_id)
        if pt == "anthropic":
            return AnthropicAiProviderAdapter(
                api_key=runtime.api_key,
                model=runtime.model_id,
                base_url=runtime.base_url,
            )
        return OpenAiCompatibleAiProviderAdapter(
            provider_type=pt,
            api_key=runtime.api_key,
            model=runtime.model_id,
            base_url=runtime.base_url,
            organization_id=runtime.organization_id,
        )

    if settings.ai_provider and settings.ai_api_key:
        pt = settings.ai_provider.strip().lower()
        if pt == "gemini":
            return GeminiAiProviderAdapter(
                api_key=settings.ai_api_key,
                model=settings.ai_model or settings.default_gemini_model,
            )
        if pt == "anthropic":
            return AnthropicAiProviderAdapter(
                api_key=settings.ai_api_key,
                model=settings.ai_model or settings.default_anthropic_model,
            )
        return OpenAiCompatibleAiProviderAdapter(
            provider_type=pt,
            api_key=settings.ai_api_key,
            model=settings.ai_model or settings.default_openai_compat_model,
        )
    return UnconfiguredAiProviderAdapter()


@app.get("/", tags=["ops"])
@app.head("/", include_in_schema=False)
async def root() -> dict[str, object]:
    """Return service metadata and links instead of 404 when visited in a browser."""
    uptime = int(time.monotonic() - _started_at)
    return {
        "status": "ok",
        "service": SERVICE_NAME,
        "version": VERSION,
        "uptime_seconds": uptime,
        "health": "/health",
        "docs": "/docs",
        "openapi": "/openapi.json",
    }


@app.get("/health", response_model=HealthPayload, tags=["ops"])
async def health() -> HealthPayload:
    """Return the service health payload."""

    get_settings()
    uptime = int(time.monotonic() - _started_at)
    return HealthPayload(
        status="ok",
        service=SERVICE_NAME,
        version=VERSION,
        uptime_seconds=uptime,
    )


@app.post(
    "/analyze",
    response_model=AnalyzeDocumentResponse,
    tags=["analyze"],
    dependencies=[Depends(verify_internal_token)],
)
async def analyze_document(request: AnalyzeDocumentRequest) -> AnalyzeDocumentResponse:
    """Extract text from a quarantined document and run AI understanding."""

    raw_bytes = _decode_bounded_base64(request.content_base64)

    try:
        adapter = get_ai_adapter(request.runtime_provider)
        return await analyze_document_with_adapter(request, raw_bytes, adapter)
    except ExtractionError as exc:
        raise HTTPException(
            status_code=422,
            detail={"reason": exc.reason, "message": exc.message},
        ) from exc
    except AiProviderError as exc:
        raise HTTPException(
            status_code=503,
            detail={"reason": "ai_unavailable", "message": str(exc)},
        ) from exc


class ExtractTextRequest(BaseModel):
    filename: str = Field(max_length=512)
    mime_type: str = Field(max_length=255)
    content_base64: str


class ExtractTextResponse(BaseModel):
    text: str
    pages_extracted: int
    total_pages: int | None = None


def _resolve_upload_kind(mime_type: str, filename: str) -> UploadKind:
    lower_mime = mime_type.lower()
    lower_name = filename.lower()
    if "pdf" in lower_mime or lower_name.endswith(".pdf"):
        return "pdf"
    if "wordprocessingml" in lower_mime or lower_name.endswith(".docx"):
        return "word_document"
    if "presentationml" in lower_mime or lower_name.endswith(".pptx"):
        return "presentation"
    if "spreadsheetml" in lower_mime or lower_name.endswith(".xlsx"):
        return "spreadsheet"
    if lower_mime.startswith("image/") or lower_name.endswith(
        (".png", ".jpg", ".jpeg", ".webp", ".gif")
    ):
        return "image"
    if lower_mime.startswith("text/") or lower_name.endswith(
        (".txt", ".csv", ".md", ".tsv", ".json")
    ):
        return "text"
    raise HTTPException(status_code=415, detail="Unsupported mime_type")


@app.post(
    "/extract-text",
    response_model=ExtractTextResponse,
    tags=["analyze"],
    dependencies=[Depends(verify_internal_token)],
)
def extract_text_endpoint(request: ExtractTextRequest) -> ExtractTextResponse:
    """Extract raw text from PDF, DOCX, PPTX, TXT/CSV/MD, or image files."""
    raw_bytes = _decode_bounded_base64(request.content_base64)
    kind = _resolve_upload_kind(request.mime_type, request.filename)

    try:
        result = extract_document(raw_bytes, kind, request.filename, max_pages=12)
        return ExtractTextResponse(
            text=result.text,
            pages_extracted=result.pages_extracted,
            total_pages=result.total_pages,
        )
    except ExtractionError as exc:
        raise HTTPException(
            status_code=422,
            detail={"reason": exc.reason, "message": exc.message},
        ) from exc
