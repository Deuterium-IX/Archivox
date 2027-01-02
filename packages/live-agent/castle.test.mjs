import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import {castle} from './castle.mjs';
import {detailState} from './block-states.mjs';

function hillside(){
  const columns=[];
  for(let x=0;x<224;x++)for(let z=0;z<224;z++){
    const y=Math.max(62,Math.round(62+(z-42)/5+Math.sin(x/15)*3));
    columns.push([x,y,z,z<42?'minecraft:water':'minecraft:grass_block']);
  }
  return {min:[0,-64,0],max:[223,319,223],columns};
}

function verify(site,facing){
  const {blocks,landmarks,poses,facing:actual}=castle(site);
  assert.equal(actual,facing);
  assert(blocks.length>100000&&blocks.length<300000);
  assert(poses.length>=12);
  assert(poses.some(p=>p.night)&&poses.some(p=>!p.night));
  const index=([x,y,z])=>x+256*(z+256*y);
  const occupied=new Set(blocks.map(index));
  const ground=new Map(site.columns.map(([x,y,z])=>[x+256*z,y]));
  const materials=new Set();
  assert.equal(occupied.size,blocks.length);
  for(const [x,y,z,state] of blocks){
    assert([x,y,z].every(Number.isSafeInteger));
    assert(y>ground.get(x+256*z));
    assert(y<=site.max[1]);
    if(state.startsWith('minecraft:lantern'))assert(occupied.has(index([x,y-1,z])));
    materials.add(state);
  }
  for(const state of materials)if(state.includes('[')||!state.startsWith('minecraft:'))
    assert.equal(detailState(state),state);
  assert([...materials].some(s=>s.startsWith('another_furniture:')));
  assert([...materials].some(s=>s.startsWith('framedblocks:')));
  for(const {x,y,z,yaw,pitch} of poses){
    assert(Math.abs(yaw)<=180&&Math.abs(pitch)<=90);
    for(const dy of [0,1])assert(!occupied.has(index([Math.floor(x),y+dy,Math.floor(z)])));
  }

  const all=new Set([index(landmarks.pier)]);
  for(const p of all)for(const delta of [1,-1,256,-256,65536,-65536]){
    if(occupied.has(p+delta))all.add(p+delta);
  }
  assert.equal(all.size,blocks.length,'detached voxels');
  // Approximate a two-block-tall walker with one-block steps on the planned
  // blocks. Trees and the actual collision shapes are checked in game.
  const walk=new Set([index(landmarks.pier)]);
  for(const p of walk)for(const delta of [1,-1,256,-256])for(const step of [0,65536,-65536]){
    const t=p+delta+step;
    if(occupied.has(t)&&!occupied.has(t+65536)&&!occupied.has(t+131072))walk.add(t);
  }
  for(const name of ['gate','bailey','inn','chapel','keep','throne'])
    assert(walk.has(index(landmarks[name])),'path to '+name);
}

test('castle orients to water, respects the hill and connects the roads',()=>verify(hillside(),'north'));
test('castle rejects incomplete plots',()=>assert.throws(()=>castle({min:[0,0,0],max:[15,127,15],columns:[]})));
const local=new URL('../../../alpine/site.json',import.meta.url);
test('alpine site integrates the pier, market, chapel and keep',{skip:!existsSync(local)},()=>{
  verify(JSON.parse(readFileSync(local,'utf8')),'west');
});
