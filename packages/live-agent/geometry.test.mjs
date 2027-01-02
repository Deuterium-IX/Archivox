import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDesign, instructions} from './geometry.mjs';
import {plan} from './planner.mjs';
import {equalState,decorationIds} from './block-states.mjs';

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

test('Stairs and connected panes mirror orientation, handedness and each face',()=>{
  const blocks=compile(['mirror','x',0,[['mirror','z',0,[
    box(1,0,1,1,0,1,'deepslate_tile_stairs[shape=outer_right,half=top,facing=east]'),
    box(1,1,1,1,1,1,'light_blue_stained_glass_pane[east=true,north=true]')
  ]]]]);
  const at=(x,y,z)=>blocks.find(b=>b[0]===x&&b[1]===y&&b[2]===z)[3];
  assert.equal(at(-1,0,1),'minecraft:deepslate_tile_stairs[facing=west,half=top,shape=outer_left,waterlogged=false]');
  assert.match(at(-1,0,-1),/facing=west,half=top,shape=outer_right/);
  assert.match(at(1,0,-1),/facing=east,half=top,shape=outer_left/);
  assert.equal(at(-1,1,-1),'minecraft:light_blue_stained_glass_pane[east=false,north=false,south=true,waterlogged=false,west=true]');
});

test('Decoration readback allows omitted defaults but detects actual direction changes',()=>{
  for(const state of ['oak_fence[west=true]','soul_lantern[hanging=true]','lantern','iron_bars[north=true]',
    'quartz_slab[type=top]','stone_brick_stairs[facing=west]','chain','birch_leaves[persistent=true]',
    'deepslate_brick_slab','spruce_stairs','glass_pane','bookshelf']){
    const full=compile(box(0,0,0,0,0,0,state))[0][3];
    assert(equalState('minecraft:'+state,full),full);
    assert(!full.includes('waterlogged=true'));
  }
  assert(!equalState('minecraft:oak_stairs','minecraft:oak_stairs[facing=east]'));
  assert(!equalState('minecraft:oak_leaves','minecraft:oak_leaves[persistent=true]'));
  assert(!equalState('some_mod:block','some_mod:block[axis=y]'));
});

test('Illegal, fluid, temporary and duplicate properties are rejected',()=>{
  for(const value of ['spruce_fence[west=true,west=false]','oak_stairs[half=left]',
    'birch_leaves','oak_leaves[persistent=false]','chain[axis=z,waterlogged=true]',
    'quartz_slab[type=top,waterlogged=true]','oak_stairs[facing=south,shape=inner]',
    'glass_pane[east=1]','iron_bars[constructor=a]','chain[axis=x=]','lantern[lit=true]',
    'chiseled_bookshelf','minecraft:chest[facing=north]','sand','gravel','stone_slab[]']){
    assert.throws(()=>compile(box(0,0,0,0,0,0,value)),/不支持材料/);
  }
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
  assert.throws(()=>compile(box(0,0,0,63,31,48)),/方块数/);
  const repeat=op=>['repeat',64,0,0,0,[op]];
  assert.throws(()=>compile(repeat(repeat(box(0,0,0)))),/操作数/);
  assert.throws(()=>compile(repeat(repeat(repeat(repeat(repeat(box(0,0,0))))))),/嵌套/);
});

test('Only the optional static decorations are admitted, preserving their namespace',()=>{
  for(const id of decorationIds){
    assert.equal(compile(box(0,0,0,0,0,0,id))[0][3],id);
    assert.throws(()=>compile(box(0,0,0,0,0,0,id+'[axis=y]')),/不支持材料/);
  }
  for(const id of ['yuushya:audio_pale_bricks','yuushya:chest','mcwpaths:unknown','evil:pale_bricks']){
    assert.throws(()=>compile(box(0,0,0,0,0,0,id)),/不支持材料/);
  }
  assert.equal(compile(box(0,0,0,63,31,47,'yuushya:black_bricks')).length,98304);
});

test('Pointed arches rise more sharply at the crown and gables join both eaves',()=>{
  const arch=compile(['pointed','stone',0,0,0,8,9,0]);
  assert.ok(has(arch,4,9,0)&&has(arch,0,0,0)&&has(arch,8,0,0));
  for(const axis of ['X','Z']){
    const roof=compile(['gable'+axis,'bricks',7,4,7,0,0,0]);
    for(let i=0;i<8;i++)for(const u of [0,3,4,7]){
      assert.ok(has(roof,axis==='X'?i:u,u===0||u===7?0:4,axis==='X'?u:i));
    }
  }
  assert.throws(()=>compile(['gableZ','stone',0,0,0,1,3,6]),/横跨/);
});
