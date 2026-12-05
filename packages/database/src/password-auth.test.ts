import assert from "node:assert/strict";
import { scryptSync } from "node:crypto";
import { describe, it } from "node:test";
import { hashPassword, verifyPassword } from "./password-auth.js";

describe("async password hashing", () => {
  it("hashes and verifies passwords asynchronously", async () => {
    const hash = await hashPassword("SmartCampus@2026");
    assert.ok(hash.startsWith("scrypt$"));
    assert.equal(await verifyPassword("SmartCampus@2026", hash), true);
    assert.equal(await verifyPassword("WrongPassword", hash), false);
  });

  it("verifies legacy scryptSync hashes in scrypt$salt$hash format", async () => {
    const legacySalt = "0123456789abcdef0123456789abcdef";
    const legacyDerived = scryptSync("LegacyPass!99", legacySalt, 64).toString("hex");
    const legacyHash = `scrypt$${legacySalt}$${legacyDerived}`;

    assert.equal(await verifyPassword("LegacyPass!99", legacyHash), true);
    assert.equal(await verifyPassword("NotLegacyPass", legacyHash), false);
  });

  it("rejects malformed hashes", async () => {
    assert.equal(await verifyPassword("anything", "invalid"), false);
    assert.equal(await verifyPassword("anything", "scrypt$$"), false);
  });
});
