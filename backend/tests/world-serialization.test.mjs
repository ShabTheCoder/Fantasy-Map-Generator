import test from "node:test";
import assert from "node:assert/strict";
import { parseWorld, stringifyWorld } from "../world-serialization.mjs";

test("round-trips typed arrays and nested world data", () => {
  const input = {
    seed: "example",
    grid: { heights: new Uint8Array([1, 20, 75]), ids: new Uint32Array([0, 1, 2]) },
    pack: { points: [[1, 2], [3, 4]] }
  };
  const output = parseWorld(stringifyWorld(input));
  assert.ok(output.grid.heights instanceof Uint8Array);
  assert.ok(output.grid.ids instanceof Uint32Array);
  assert.deepEqual([...output.grid.heights], [1, 20, 75]);
  assert.deepEqual([...output.grid.ids], [0, 1, 2]);
  assert.deepEqual(output.pack.points, input.pack.points);
});

test("round-trips maps, sets, and array buffers", () => {
  const input = {
    lookup: new Map([["a", 1]]),
    flags: new Set(["x", "y"]),
    bytes: Uint8Array.from([9, 8, 7]).buffer
  };
  const output = parseWorld(stringifyWorld(input));
  assert.deepEqual([...output.lookup.entries()], [["a", 1]]);
  assert.deepEqual([...output.flags.values()], ["x", "y"]);
  assert.deepEqual([...new Uint8Array(output.bytes)], [9, 8, 7]);
});
