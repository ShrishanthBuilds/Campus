"""Security tests for services/ai: internal token auth, SSRF guard, and payload limits."""

from __future__ import annotations

import base64
from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.main import app


@pytest.fixture
def client() -> Generator[TestClient]:
    get_settings.cache_clear()
    with TestClient(app) as tc:
        yield tc
    get_settings.cache_clear()


def test_extract_text_requires_internal_token_when_configured(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_INTERNAL_TOKEN", "super-secret-token")
    get_settings.cache_clear()

    payload = {
        "filename": "notes.txt",
        "mime_type": "text/plain",
        "content_base64": base64.b64encode(b"hello world").decode("ascii"),
    }

    res_missing = client.post("/extract-text", json=payload)
    assert res_missing.status_code == 401

    res_wrong = client.post(
        "/extract-text",
        json=payload,
        headers={"X-Internal-Token": "wrong-token"},
    )
    assert res_wrong.status_code == 401

    res_ok = client.post(
        "/extract-text",
        json=payload,
        headers={"X-Internal-Token": "super-secret-token"},
    )
    assert res_ok.status_code == 200
    assert "hello world" in res_ok.json()["text"]


def test_extract_text_fails_closed_in_non_dev_without_token(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("NODE_ENV", "production")
    monkeypatch.delenv("AI_INTERNAL_TOKEN", raising=False)
    get_settings.cache_clear()

    payload = {
        "filename": "notes.txt",
        "mime_type": "text/plain",
        "content_base64": base64.b64encode(b"hello").decode("ascii"),
    }
    res = client.post("/extract-text", json=payload)
    assert res.status_code == 403


def test_extract_text_rejects_oversized_payload(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_INTERNAL_TOKEN", "tok")
    monkeypatch.setenv("AI_MAX_PAYLOAD_BYTES", "10")
    get_settings.cache_clear()

    payload = {
        "filename": "big.txt",
        "mime_type": "text/plain",
        "content_base64": base64.b64encode(b"01234567890123456789").decode("ascii"),
    }
    res = client.post("/extract-text", json=payload, headers={"X-Internal-Token": "tok"})
    assert res.status_code == 413


def test_analyze_blocks_ssrf_runtime_provider_urls(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_INTERNAL_TOKEN", "tok")
    get_settings.cache_clear()

    runtime_provider: dict[str, str] = {
        "provider_type": "openai",
        "api_key": "sk-test",
        "base_url": "http://169.254.169.254/latest/meta-data",
        "model_id": "gpt-4o-mini",
    }
    base_payload: dict[str, object] = {
        "filename": "doc.txt",
        "kind": "text",
        "mime_type": "text/plain",
        "content_base64": base64.b64encode(b"syllabus").decode("ascii"),
        "context": {"subjects": []},
        "runtime_provider": runtime_provider,
    }
    res = client.post("/analyze", json=base_payload, headers={"X-Internal-Token": "tok"})
    assert res.status_code == 400

    runtime_provider["base_url"] = "https://127.0.0.1:8080/v1"
    res2 = client.post("/analyze", json=base_payload, headers={"X-Internal-Token": "tok"})
    assert res2.status_code == 400


def test_extract_text_rejects_unsupported_mime_type_with_415(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("AI_INTERNAL_TOKEN", "tok")
    get_settings.cache_clear()

    payload = {
        "filename": "archive.bin",
        "mime_type": "application/x-msdownload",
        "content_base64": base64.b64encode(b"MZ").decode("ascii"),
    }
    res = client.post("/extract-text", json=payload, headers={"X-Internal-Token": "tok"})
    assert res.status_code == 415
