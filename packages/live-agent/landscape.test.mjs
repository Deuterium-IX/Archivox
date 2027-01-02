import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "./planner.mjs";
import { rotateState } from "./landscape.mjs";

function shore() {
  const blocks = [];
  for (let x=-15; x<=14; x++) for (let z=-14; z<=14; z++) {
    const river = x >= 8, wall = x===7 && z>=-3 && z<=3;
    const h = wall ? 6 : river ? 0 : Math.max(1,-x-3) + (z < -10 ? 1 : 0);
    blocks.push([x,h,z,"minecraft:"+(wall ? "bricks" : river ? "water" : "stone")]);
  }
  return { min:[-15,0,-14], max:[14,25,14], blocks,
    protectedBoxes:[{min:[-1,1,-12],max:[6,3,-5]}] };
}

test("hillside river bank, wall and protected land constrain the site and entry", () => {
  const input = shore();
  const {summary,changes} = plan(input, "依山傍水，面向河流的小木屋");
  const a = summary.landscape;
  assert.equal(a.facing,"east");
  assert.equal(a.waterDistance,4);
  assert.equal(plan(input,"临水小木屋").summary.landscape.waterDistance,2);
  assert.ok(a.rearRise>0 && a.candidates>1 && a.waterRays>=3);
  assert.ok(a.entry[2]>3);
  assert.equal(a.foundation,summary.foundation);
  assert.ok(changes.every(([x,,z]) => x<7 && !(x>=-1 && x<=6 && z>=-12 && z<=-5)));
  assert.equal(plan(input,"普通小木屋").summary.landscape,undefined);
});

for (const [i,facing] of ["north","east","south","west"].entries()) {
  test("fixed " + facing + " overrides river, even width and directional blocks rotate together", () => {
    const blueprint = {blocks:[[0,0,0,"minecraft:stone"],[5,0,3,"minecraft:stone"],
      [3,0,0,"minecraft:oak_stairs[facing=north,half=top,shape=inner_left,waterlogged=false]"]]};
    const {summary,changes} = plan(shore(),"临水，正门朝"+"北东南西"[i],blueprint);
    const {landscape,origin:[x,y,z]} = summary;
    assert.equal(landscape.facing,facing);
    assert.equal(landscape.rotation,i*90);
    assert.deepEqual(summary.size,i%2 ? [4,1,6] : [6,1,4]);
    const [a,b]=[[3,0],[3,3],[2,3],[0,2]][i];
    assert.deepEqual(landscape.entry,[x+a,y,z+b]);
    const stair = changes.find(c=>c[4].includes("stairs"));
    assert.deepEqual(stair.slice(0,3),landscape.entry);
    assert.ok(stair[4].includes("facing="+facing+",half=top,shape=inner_left"));
  });
}

test("rotate pane connections, log axes and default stair direction", () => {
  const pane = "minecraft:glass_pane[east=true,north=false,south=true,waterlogged=false,west=false]";
  assert.equal(rotateState(pane,1),"minecraft:glass_pane[east=false,north=false,south=true,waterlogged=false,west=true]");
  assert.equal(rotateState("minecraft:oak_log[axis=z]",3),"minecraft:oak_log[axis=x]");
  assert.match(rotateState("minecraft:oak_stairs",2),/facing=south/);
});

test("a blocked only landing prevents placement without clearing obstacles", () => {
  const scan = shore();
  scan.max=[-9,25,-7];
  scan.blocks=scan.blocks.filter(([x,,z])=>x<=-9&&z<=-7).map(([x,,z])=>[x,1,z,"minecraft:stone"]);
  scan.blocks.push([-12,2,-14,"minecraft:chest"]);
  assert.throws(()=>plan(scan,"依景朝北小木屋"),/入口/);
});

test("simulator reaches each rotated template doorway without repair", async () => {
  const { assess } = await import("./simulator.mjs");
  const scan = shore();
  for (const dir of "北东南西") {
    const p = plan(scan,"依景，朝"+dir+"的小屋 6×7×6");
    assert.equal(assess(scan,p.changes,p.summary,{repair:false}).metrics.reachableEntrances,1);
  }
});
