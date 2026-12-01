import test from "node:test";
import assert from "node:assert/strict";
import { validateGenerationInput } from "../generation-input.mjs";

test("fills safe defaults and creates a seed", () => {
  const input = validateGenerationInput({});
  assert.equal(input.width, 1280);
  assert.equal(input.height, 800);
  assert.equal(input.points, 10000);
  assert.equal(typeof input.seed, "string");
  assert.ok(input.seed.length > 0);
});

test("accepts a supported explicit configuration", () => {
  const input = validateGenerationInput({
    seed: "my-world-42",
    width: 1600,
    height: 900,
    points: 5000,
    template: "continents"
  });
  assert.deepEqual(input, {
    seed: "my-world-42",
    width: 1600,
    height: 900,
    points: 5000,
    template: "continents"
  });
});

test("rejects excessive point counts", () => {
  assert.throws(() => validateGenerationInput({ points: 20000 }, { maxPoints: 10000 }), /points/);
});

test("rejects unsupported templates and malformed seeds", () => {
  assert.throws(() => validateGenerationInput({ template: "not-a-template" }), /template/);
  assert.throws(() => validateGenerationInput({ seed: "bad seed" }), /seed/);
});

test("rejects invalid dimensions and unsupported point counts", () => {
  assert.throws(() => validateGenerationInput({ width: 10 }), /width/);
  assert.throws(() => validateGenerationInput({ points: 1234 }), /points/);
});
