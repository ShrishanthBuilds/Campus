/**
 * Extract plain or OCR text from an uploaded schedule document or image by
 * decoding plain text locally and delegating binary documents/images to the
 * Python `services/ai` `/extract-text` endpoint.
 */
export async function extractUploadedScheduleText(options: {
  readonly buffer: Buffer;
  readonly filename: string;
  readonly mimeType: string;
  readonly aiServiceUrl?: string | undefined;
}): Promise<string> {
  const mime = options.mimeType || "application/octet-stream";
  const isPlainText =
    mime.startsWith("text/") || /\.(txt|csv|md|tsv|json)$/i.test(options.filename);

  if (isPlainText) {
    return options.buffer.toString("utf8");
  }

  const aiBase = (
    options.aiServiceUrl ??
    process.env["AI_SERVICE_URL"] ??
    "http://127.0.0.1:8010"
  ).replace(/\/+$/, "");
  try {
    const aiHeaders: Record<string, string> = { "Content-Type": "application/json" };
    const aiToken = process.env["AI_INTERNAL_TOKEN"];
    if (aiToken) {
      aiHeaders["X-Internal-Token"] = aiToken;
    }
    const aiRes = await fetch(`${aiBase}/extract-text`, {
      method: "POST",
      headers: aiHeaders,
      body: JSON.stringify({
        filename: options.filename,
        mime_type: mime,
        content_base64: options.buffer.toString("base64"),
      }),
      signal: AbortSignal.timeout(35_000),
    });
    if (aiRes.ok) {
      const data = (await aiRes.json()) as { text?: string };
      return data.text ?? "";
    }
  } catch {
    // Fall back to vision-only / deterministic parsing if AI OCR service is unavailable
  }
  return "";
}
