import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ZodError, z } from "zod";
import { ApiError } from "./errors.js";
import {
  asBodyParserError,
  asMulterError,
  asPrismaError,
  asStorageError,
  mapKnownError,
} from "./error-handler.js";

describe("central error handler mappings", () => {
  it("maps domain ApiError with details", () => {
    const mapped = mapKnownError(new ApiError(409, "CONFLICT", "in use", { id: 1 }));
    assert.deepEqual(mapped, {
      status: 409,
      code: "CONFLICT",
      message: "in use",
      details: { id: 1 },
    });
  });

  it("maps Zod errors without echoing rejected values", () => {
    const result = z.object({ email: z.string().email() }).safeParse({ email: "secret-value" });
    assert.equal(result.success, false);
    if (result.success) return;
    const mapped = mapKnownError(new ZodError(result.error.issues));
    assert.equal(mapped?.status, 400);
    assert.equal(mapped?.code, "VALIDATION_FAILED");
    assert.equal(JSON.stringify(mapped).includes("secret-value"), false);
    assert.ok(
      (mapped?.details as { issues: { path: string }[] }).issues.some(
        (issue) => issue.path === "email",
      ),
    );
  });

  it("maps Prisma unique conflicts and missing records", () => {
    const unique = asPrismaError({
      name: "PrismaClientKnownRequestError",
      code: "P2002",
      clientVersion: "7.10.1",
    });
    assert.equal(unique?.status, 409);
    assert.equal(unique?.code, "CONFLICT");

    const missing = asPrismaError({
      name: "PrismaClientKnownRequestError",
      code: "P2025",
      clientVersion: "7.10.1",
    });
    assert.equal(missing?.status, 404);
    assert.equal(missing?.code, "NOT_FOUND");

    assert.equal(asPrismaError(new Error("not prisma")), undefined);
    assert.equal(asPrismaError(Object.assign(new Error("spoofed"), { code: "P2025" })), undefined);
  });

  it("maps Multer upload errors", () => {
    const tooLarge = asMulterError({ name: "MulterError", code: "LIMIT_FILE_SIZE" });
    assert.equal(tooLarge?.status, 413);
    const generic = asMulterError({ name: "MulterError", code: "LIMIT_UNEXPECTED_FILE" });
    assert.equal(generic?.status, 400);
    assert.equal(asMulterError(new Error("other")), undefined);
  });

  it("maps body parser errors", () => {
    assert.equal(asBodyParserError({ type: "entity.too.large" })?.status, 413);
    assert.equal(asBodyParserError({ type: "entity.parse.failed" })?.status, 400);
    assert.equal(asBodyParserError({ type: "charset.unsupported" })?.status, 415);
    assert.equal(asBodyParserError(new Error("other")), undefined);
  });

  it("returns undefined for storage errors that are not storage errors", () => {
    assert.equal(asStorageError(new Error("other")), undefined);
  });
});
