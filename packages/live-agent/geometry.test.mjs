import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDesign, instructions} from './geometry.mjs';
import {plan} from './planner.mjs';

const compile = (...ops) => compileDesign({ops}).blocks;
const box = (x,y,z,X=x,Y=y,Z=z,state='stone') => ['box',state,x,y,z,X,Y,Z];
const has = (blocks,x,y,z) => blocks.some(([i,j,k])=> i===x && j===y && k===z);

test('The model example compiles, fits a scanned plot and produces only air placements',()=>{
  const recipe = JSON.parse(instructions.match(/\{"ops":.*\}/)[0]);
  const scan = {min:[0,0,0],max:[7,15,7],dimension:'minecraft:overworld',
    blocks:Array.from({length:64},(_,n)=>[n%8,0,Math.floor(n/8),'minecraft:grass_block'])};
  const blueprint = compileDesign(recipe);
  const result = plan(scan,'任意几何',blueprint);
  assert.equal(result.changes.length,blueprint.blocks.length);
  assert(result.changes.every(([x,y,z,before])=>y>0 && x>=0 && z>=0 && before==='minecraft:air'));
});

test('Shell surfaces survive, subtraction never writes world air, and the last paint wins',()=>{
  const blocks = compile(['shell','bricks',4,4,4,0,0,0], box(2,1,0,2,2,0,'air'),
    box(3,2,0,3,2,0,'minecraft:glass'));
  assert.equal(blocks.length,125-27-2);
  assert(!has(blocks,2,2,2));
  assert(!has(blocks,2,2,0));
  assert.equal(blocks.filter(b=>b[3]==='minecraft:glass').length,1);
  assert(!blocks.some(b=>b[3]==='minecraft:air'));
});

test('Nested mirror and repeat preserve local coordinates and log orientation',()=>{
  const blocks=compile(['mirror','z',1,[['repeat',3,0,0,2,[box(3,0,2,3,1,2,'oak_log[axis=x]')]]]]);
  assert.equal(blocks.length,12);
  assert.deepEqual(blocks.filter(b=>b[1]===0).map(b=>b[2]),[2,4,6,0,-2,-4]);
  assert(blocks.every(b=>b[3]==='minecraft:oak_log[axis=x]'));
});

test('Line, vertical arches, ellipses and rings connect by faces without accidental floating parts',()=>{
  const line=compile(['line','clay',0,0,0,-7,6,4]);
  assert.equal(line.length,18);
  assert(has(line,-7,6,4));
  for (const span of [2,3,10,11]) {
    const arch=compile(['arch','quartz_block',0,0,0,0,7,span]);
    assert(has(arch,0,7,Math.floor(span/2)));
    for (const [x,y,z] of arch) assert(has(arch,x,y,span-z));
  }
  const ring=compile(box(-3,0,0),['ring','gold_block',-3,1,-3,3,1,3]);
  assert(!has(ring,0,1,0));
  const disc=compile(['ellipse','sea_lantern',-3,0,-3,3,2,3]);
  assert(has(disc,0,1,0));
  assert(!has(disc,3,1,3));
  const narrow=compile(['ellipse','glass',0,0,0,1,0,31]);
  assert(has(narrow,0,0,0));
  assert(has(narrow,1,0,31));
});

test('Disconnected pieces, corner contact and adjacency across key boundaries are rejected',()=>{
  assert.throws(()=>compile(box(0,0,0),box(1,1,0)),/悬空.*1,1,0/);
  assert.throws(()=>compile(box(127,0,127),box(-127,1,-127)),/悬空/);
  assert.throws(()=>compile(box(0,1,0)),/y=0/);
  assert.throws(()=>compile(box(0,0,0,0,0,0,'air')),/地基/);
});

test('Reject malformed or unbounded model input and non-whitelisted states',()=>{
  for (const state of ['lava','minecraft:chest','stone[axis=y]','oak_log[axis=w]','evil:oak_log','__proto__']) {
    assert.throws(()=>compile(box(1,0,1,1,0,1,state)),/ops\[0\].*不支持材料/);
  }
  assert.throws(()=>compileDesign({ops:'not code'}),/操作/);
  assert.throws(()=>compile(['execute','stone',0,0,0,1,1,1]),/未知/);
  assert.throws(()=>compile(box(1.2,0,1)),/整数/);
  assert.throws(()=>compile(['arch','stone',0,0,0,4,7,4]),/固定/);
  assert.throws(()=>compile(['repeat',3,0,100,0,[box(0,0,0)]]),/超界/);
  assert.throws(()=>compile(box(-127,0,-127,127,127,127)),/体积/);
  assert.throws(()=>compile(box(0,0,0,32,32,32)),/方块数/);
  const repeat=op=>['repeat',64,0,0,0,[op]];
  assert.throws(()=>compile(repeat(repeat(box(0,0,0)))),/操作数/);
  assert.throws(()=>compile(repeat(repeat(repeat(repeat(repeat(box(0,0,0))))))),/嵌套/);
});
