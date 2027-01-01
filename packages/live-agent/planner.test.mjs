import test from "node:test";
import assert from "node:assert/strict";
import { analyze, plan } from "./planner.mjs";

function scan(width = 17, depth = width, height = 16) {
  const min = [-8, -61, -8], max = [-9 + width, -61 + height, -9 + depth];
  const blocks = [];
  for (let x = min[0]; x <= max[0]; x++) for (let z = min[2]; z <= max[2]; z++) {
    blocks.push([x, min[1], z, "minecraft:grass_block[snowy=false]"]);
  }
  return { dimension: "minecraft:overworld", min, max, blocks };
}

test("analysis takes highest surfaces regardless of order and counts missing columns", () => {
  const input = scan(2);
  input.blocks.pop();
  input.blocks.unshift([-8, -60, -8, "minecraft:water[level=0]"], [-7, -59, -8, "minecraft:chest"]);
  const result = analyze(input);
  assert.equal(result.waterColumns, 1);
  assert.equal(result.unknownColumns, 1);
  assert.equal(result.obstructedColumns, 1);
  assert.equal(result.terrainColumns, 1);
  assert.equal(result.surfaceMin, -61);
  assert.equal(result.surfaceMax, -61);
});

for (const [wish, type, style, size] of [
  ["建一座宽9深7高8的中世纪小屋", "house", "medieval", [9, 8, 7]],
  ["现代塔楼 6×6×12", "tower", "modern", [6, 12, 6]],
  ["中式凉亭", "pavilion", "chinese", [7, 6, 7]],
  ["原木小屋", "house", "timber", [7, 7, 7]],
  ["城堡", "castle", "medieval", [13, 9, 13]],
]) {
  test(wish + " produces a deterministic, non-overlapping plan in inclusive bounds", () => {
    const input = scan();
    const { summary, changes, svg } = plan(input, wish);
    assert.equal(summary.type, type);
    assert.equal(summary.style, style);
    assert.deepEqual(summary.size, size);
    assert.equal(summary.count, changes.length);
    assert.deepEqual(changes, plan(input, wish).changes);
    assert.equal(new Set(changes.map(c => c.slice(0, 3).join())).size, changes.length);
    assert.match(svg, /^<svg .*<path .*<\/svg>$/s);
    assert.ok(svg.includes(summary.count + " 格"));
    const [x, y, z] = summary.origin;
    assert.equal(y, -60);
    assert.ok(!changes.some(c => c[0] === x + Math.floor(size[0] / 2) && c[2] === z && [y + 1, y + 2].includes(c[1])));
    for (const [i, c] of changes.entries()) {
      assert.ok(i === 0 || c[1] >= changes[i - 1][1]);
      assert.ok(c.slice(0, 3).every((v, j) => v >= input.min[j] && v <= input.max[j]));
      assert.equal(c[3], "minecraft:air");
    }
  });
}

test("sloping ground is supported without modifying terrain", () => {
  const input = scan(7, 7, 9);
  for (const b of input.blocks) b[1] += (b[0] === -8 ? 2 : 0);
  const { changes, summary } = plan(input, "小屋");
  assert.equal(summary.foundation, 6 * 7 * 2);
  assert.equal(changes[0][4], "minecraft:cobblestone");
  assert.equal(changes.at(-1)[1], input.max[1]);
  assert.ok(changes.every(([x, y]) => y > (x === -8 ? -59 : -61)));
});

test("avoids occupied sites and refuses water, unknown, steep and short sites", () => {
  const input = scan(15, 7);
  input.blocks.push([-1, -60, -5, "minecraft:oak_planks"]);
  const { changes } = plan(input, "小屋");
  assert.ok(changes.every(c => c[0] < -1) || changes.every(c => c[0] > -1));
  for (const state of ["minecraft:water", "minecraft:chest", "minecraft:oak_log", "example:machine"]) {
    const blocked = scan(7);
    blocked.blocks.push([-7, -60, -7, state]);
    assert.throws(() => plan(blocked, "小屋"), /地基/);
  }
  const steep = scan(7);
  steep.blocks[0][1] += 5;
  assert.throws(() => plan(steep, "小屋"), /地基/);
  steep.blocks.shift();
  assert.throws(() => plan(steep, "小屋"), /地基/);
  assert.throws(() => plan(scan(7, 7, 6), "小屋"), /地基/);
  assert.throws(() => plan(scan(), "4×4 城堡"), /宽深/);
  assert.throws(() => plan(scan(), "建造空间站"), /blueprint/);
});

test("custom blocks retain properties, ignore air and normalize negative offsets", () => {
  const blocks = [[-3, -3, 2, "minecraft:oak_log[axis=x]"], [-4, 0, 0, "minecraft:air"]];
  const result = plan(scan(), "custom", { blocks });
  assert.deepEqual(result.changes, [[0, -60, 0, "minecraft:air", "minecraft:oak_log[axis=x]"]]);
  for (const bad of [[blocks[0], blocks[0]], [[0, 0, 0, "<script>"]], [], [[0, 1.5, 2, "minecraft:stone"]]]) {
    assert.throws(() => plan(scan(), "", { blocks: bad }), /蓝图/);
  }
});
