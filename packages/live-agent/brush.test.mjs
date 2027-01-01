import test from 'node:test';
import assert from 'node:assert/strict';
import {planBrush} from './brush.mjs';

const scan={min:[12,62,0],max:[43,75,31],blocks:Array.from({length:1024},(_,i)=>
  [12+i%32,62,i>>5,'minecraft:grass_block'])};
const brush={spacing:4,ops:[['box','stone',0,0,0,0,3,0],['box','glowstone',-1,4,0,1,4,0]]};
test('Path stamps carry spacing over corners, skipping the whole overhanging lamp',()=>{
  const site={...scan,protectedBoxes:[{min:[17,62,3],max:[17,70,3]}]};
  const {summary,changes}=planBrush(site,{...brush,path:[[2,3],[8,3],[8,9]]});
  assert.equal(summary.requested,4);
  assert.equal(summary.stamped,3);
  assert.equal(summary.skipped,1);
  assert.equal(changes.length,21);
  assert.deepEqual(changes.filter(c=>c[1]===63).map(c=>[c[0],c[2]]),[[14,3],[20,5],[20,9]]);
});
test('Scatter is reproducible, non-overlapping and leaves the input untouched',()=>{
  const spec={...brush,count:18,seed:404};
  const a=planBrush(scan,spec);
  assert.equal(a.summary.stamped,18);
  assert.deepEqual(planBrush(scan,spec).changes,a.changes);
  assert.equal(new Set(a.changes.map(c=>c.slice(0,3).join())).size,18*7);
  assert.equal(scan.blocks.length,1024);
});
test('Reject ambiguous, oversized or out-of-bounds brushes',()=>{
  for(const options of [{spacing:0,count:4},{count:400},{count:1,path:[[1,1],[4,4]]},{path:[[1,2],[32,3]]}])
    assert.throws(()=>planBrush(scan,{...brush,...options}));
});
