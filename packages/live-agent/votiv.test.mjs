import test from 'node:test';
import assert from 'node:assert/strict';
import {votiv} from './votiv.mjs';
import {assess} from './simulator.mjs';

const id=(x,y,z)=>x+65*(z+109*y);
const metricRows=blocks=>blocks.map(([x,y,z,s])=>[x,y,z,'minecraft:air',s]);

test('Votive church: full-height towers, three portals, transverse sightlines, altar and nave',()=>{
  const {blocks,landmarks}=votiv();
  const world=new Map(blocks.map(([x,y,z,state])=>[id(x,y,z),state]));
  assert.equal(world.size,blocks.length);
  assert(blocks.length>35000&&blocks.length<=60000);
  assert.equal(landmarks.piers.length,9);
  for(const [x,y,z,state] of blocks){
    assert(x>=0&&x<=64&&y>=0&&y<=98&&z>=0&&z<=108);
    if(state.includes(':lantern['))assert(world.has(id(x,y-1,z)));
  }
  for(const p of landmarks.towers)assert.equal(world.get(id(...p)),'minecraft:gold_block');
  for(const x of [16,32,48])for(let z=0;z<=24;z++){
    assert(world.has(id(x,0,z)));
    for(const h of [1,2])assert(!world.has(id(x,h,z)),[x,h,z].join());
  }
  for(let z=24;z<84;z++){
    const y=z>=80?1:0;
    assert(world.has(id(32,y,z)));
    for(const h of [1,2])assert(!world.has(id(32,y+h,z)),[32,y+h,z].join());
  }
  for(let x=7;x<=57;x++)for(const h of [1,2]){
    assert(!world.has(id(x,h,62)),[x,h,62].join());
  }
  assert.equal(world.get(id(...landmarks.rose)),'minecraft:glowstone');
  assert.equal(world.get(id(32,12,87)),'minecraft:gold_block');
  assert.equal(world.get(id(16,48,18)),'minecraft:chain[axis=y,waterlogged=false]');
  const scan={dimension:'minecraft:overworld',min:[-1,-1,-1],max:[65,100,109],
    blocks:Array.from({length:67*111},(_,i)=>[i%67-1,-1,Math.floor(i/67)-1,'minecraft:grass_block'])};
  const summary={type:'blueprint',habitable:true,size:[65,99,109],origin:[0,0,0]};
  const {metrics}=assess(scan,metricRows(blocks),summary,{repair:false});
  assert.equal(metrics.floating,0);
  assert.equal(metrics.reachableEntrances,1);
  assert(metrics.reachableRatio>.98);
});

test('Votive church: materials, lantern palette, deterministic dimensions and original vanilla fallback',()=>{
  const {blocks}=votiv();
  const modded=blocks.filter(b=>!b[3].startsWith('minecraft:'));
  assert.equal(new Set(modded.map(b=>b[3])).size,9);
  assert(modded.length>500);
  const alternative={stone:'smooth_sandstone',roof:'dark_oak_planks',wood:'spruce',
    style:'flamboyant',modded:false,glass:'purple',lighting:'pearl',carpet:'blue',
    spire:'slate',spireHeight:94,towerOffset:17,bays:6,aisleWidth:7,roseRadius:7};
  const alt=votiv(alternative);
  assert.deepEqual(alt,votiv(alternative));
  assert.deepEqual(alt.landmarks.towers,[[15,94,18],[49,94,18]]);
  assert(alt.blocks.every(b=>b[3].startsWith('minecraft:')));
  assert(alt.blocks.some(b=>b[3]==='minecraft:purple_stained_glass'));
  assert(alt.blocks.some(b=>b[3].startsWith('minecraft:spruce_stairs[')));
  assert(alt.blocks.length<=60000);
});

test('Votive church rejects material injection and invalid proportions',()=>{
  for(const options of [{stone:'minecraft:command_block'},{glass:'white\n'},{roof:'water'},
    {spireHeight:101},{roseRadius:5.5},{towerOffset:0},{bays:99},{aisleWidth:NaN}]){
    assert.throws(()=>votiv(options),/Invalid Votiv/);
  }
});

test('Rosette enlargement and alternative tracery preserve a grounded shell',()=>{
  const {blocks}=votiv({roseRadius:7,style:'flamboyant'});
  const unvisited=new Set(blocks.map(([x,y,z])=>id(x,y,z)));
  const queue=[];
  for(const v of unvisited)if(v<65*109){unvisited.delete(v);queue.push(v)}
  for(let i=0;i<queue.length;i++){
    const key=queue[i];
    const x=key%65,z=Math.floor(key/65)%109;
    const offsets=[65*109,-65*109];
    if(x>0)offsets.push(-1);
    if(x<64)offsets.push(1);
    if(z>0)offsets.push(-65);
    if(z<108)offsets.push(65);
    for(const step of offsets)if(unvisited.delete(key+step))queue.push(key+step);
  }
  assert.equal(unvisited.size,0);
});
