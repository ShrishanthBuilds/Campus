import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRole, ROLES } from "./principal.js";

describe("roles", () => {
  it("matches the four supported roles", () => {
    assert.deepEqual([...ROLES], ["admin", "teacher", "cr", "student"]);
  });

  it("narrows known role values", () => {
    assert.equal(isRole("admin"), true);
    assert.equal(isRole("teacher"), true);
    assert.equal(isRole("cr"), true);
    assert.equal(isRole("student"), true);
  });

  it("rejects unknown or removed values", () => {
    assert.equal(isRole("hod"), false);
    assert.equal(isRole("principal"), false);
    assert.equal(isRole(""), false);
    assert.equal(isRole(undefined), false);
  });
});
