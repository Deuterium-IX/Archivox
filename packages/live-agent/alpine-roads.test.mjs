import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import {alpineRoads} from './alpine-roads.mjs';
import {detailState} from './block-states.mjs';

const survey=new URL('../../../alpine/',import.meta.url);
const coordinate=([x,y,z])=>[x,y,z].join();
const fields=['built','natural','prune','plan'];
test('profile refuses a different survey',()=>{
  assert.throws(()=>alpineRoads({plan:{landmarks:{pier:[0,0,0]}}}),/surveyed/);
});

test('offline profile never fills natural blocks and flags missing destinations',()=>{
  const data={built:{blocks:[]},natural:[[-116,66,-73,'minecraft:oak_log']],
    plan:{landmarks:{pier:[-159,65,-73],keep:[-32,111,-73]}}};
  const before=structuredClone(data);
  const result=alpineRoads(data);
  assert.deepEqual(data,before);
  assert(!result.after.keep.reachable);
  assert(!result.changes.some(b=>coordinate(b)==='-116,66,-73'));
  assert(result.skipped.some(b=>coordinate(b)==='-116,66,-73'));
});

test('Alpine readback provides a step-free route via stairs to every destination',{
  skip:!fields.every(f=>existsSync(new URL(f+'.json',survey)))
},()=>{
  const data=Object.fromEntries(fields.map(f=>[f,JSON.parse(readFileSync(new URL(f+'.json',survey),'utf8'))]));
  const out=alpineRoads(data);
  assert(!out.beforeWithoutJump.keep.reachable);
  assert(out.before.keep.rises>40);
  assert.equal(out.skipped.length,0);
  assert.equal(new Set(out.changes.map(coordinate)).size,out.changes.length);
  const combined=new Map(data.natural.map(b=>[coordinate(b),b[3]]));
  for(const b of data.prune)combined.delete(coordinate(b));
  const old=new Set(data.built.blocks.map(coordinate));
  for(const b of out.changes){
    assert(!combined.has(coordinate(b))||old.has(coordinate(b)));
    if(b[3].includes('['))assert.equal(detailState(b[3]),b[3]);
  }
  for(const b of out.blocks)combined.set(coordinate(b),b[3]);
  const dir={east:[1,0],west:[-1,0],north:[0,-1],south:[0,1]};
  for(const [name,path] of Object.entries(out.routes)){
    assert(out.after[name].reachable,name);
    assert.deepEqual(path[0],data.plan.landmarks.pier);
    assert.equal(path.length,out.after[name].steps+1);
    // Independently sample the lower and upper halves of every tread.
    // Along the path, the player's feet must never rise more than half a block.
    let last;
    for(let i=0;i<path.length;i++){
      const [x,y,z]=path[i],floor=combined.get(coordinate(path[i]));
      assert(floor);
      assert(!combined.has(coordinate([x,y+1,z])));
      assert(!combined.has(coordinate([x,y+2,z])));
      let entry=y+1,exit=y+1;
      const stair=floor.match(/_stairs\[facing=(\w+),/);
      if(stair){
        const [dx,dz]=dir[stair[1]];
        const [a,,b]=path[i-1],[c,,d]=path[i+1];
        if(a===x-dx&&b===z-dz){
          assert(c===x+dx&&d===z+dz);
          entry-=.5;
        }else{
          assert(a===x+dx&&b===z+dz&&c===x-dx&&d===z-dz);
          exit-=.5;
        }
      }
      if(last!==undefined)assert(Math.abs(entry-last)<=.5,name+' at '+path[i]);
      last=exit;
    }
  }
});
