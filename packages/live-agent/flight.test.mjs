import assert from 'node:assert/strict';
import test from 'node:test';
import {flight} from './flight.mjs';
import {SimWorld} from './simulator.mjs';

const air='minecraft:air',stone='minecraft:stone',glass='minecraft:glass';
const flat=()=>({dimension:'minecraft:overworld',min:[-16,-61,-16],max:[15,-24,15],
  blocks:Array.from({length:1024},(_,i)=>[i%32-16,-61,(i>>5)-16,'minecraft:grass_block[snowy=false]'])});
function house(){
  const changes=[];
  for(let x=-3;x<=3;x++)for(let z=-3;z<=3;z++){
    changes.push([x,-60,z,air,stone],[x,-56,z,air,stone]);
    if(Math.abs(x)===3||Math.abs(z)===3){
      for(let y=-59;y<=-57;y++)if(x!==0||z!==-3||y===-57)
        changes.push([x,y,z,air,glass]);
    }
  }
  return {changes,summary:{type:'house'}};
}
function assertClear(scan,trial,shots){
  const world=new SimWorld(scan).apply(trial.changes);
  for(const {x,y,z,yaw,pitch} of shots){
    assert.equal(world.get(Math.floor(x),y,Math.floor(z)),air);
    assert.equal(world.get(Math.floor(x),y+1,Math.floor(z)),air);
    assert(Math.abs(yaw)<=180&&Math.abs(pitch)<=90);
  }
}

test('Day and night fly to opposite interior corners and face across a glass room',()=>{
  const scan=flat(),trial=house(),shots=flight(scan,trial);
  const [nw,day,ne,night]=shots;
  assert.deepEqual(shots.map(s=>s.night),[false,false,true,true]);
  assert(nw.x< -3&&nw.z< -3&&nw.yaw<0&&nw.pitch>0);
  assert(ne.x>3&&ne.z< -3&&ne.yaw>0&&ne.pitch>0);
  for(const s of [day,night]){
    assert.match(s.label,/室内/);
    assert.equal(s.y,-59);
    assert.equal(Math.abs(s.x-.5),2);
    assert.equal(Math.abs(s.z-.5),2);
    assert.equal(s.yaw,Math.atan2(s.x-.5,.5-s.z)*180/Math.PI);
  }
  assert.notEqual(day.x,night.x);
  assertClear(scan,trial,shots);
  assert.deepEqual(flight(scan,{changes:[...trial.changes].reverse()}),shots);
});

test('Terrain does not distract the framing and a tree never occupies the camera',()=>{
  const scan=flat(),trial=house(),shots=flight(scan,trial);
  for(let x=5;x<=14;x++)for(let z=4;z<=12;z++)trial.changes.push([x,-60,z,air,'minecraft:dirt']);
  assert.deepEqual(flight(scan,trial),shots);
  for(const s of [shots[0],shots[2]])scan.blocks.push([Math.floor(s.x),s.y+1,Math.floor(s.z),'minecraft:oak_leaves']);
  const updated=flight(scan,trial);
  assertClear(scan,trial,updated);
  assert.notDeepEqual(updated[0],shots[0]);
  assert.notDeepEqual(updated[2],shots[2]);
});

test('Indoor views avoid central pillars, outdoor decks and low ceilings',()=>{
  const scan=flat(),trial=house();
  for(let y=-59;y<=-57;y++)trial.changes.push([0,y,0,air,stone]);
  const [,a,,b]=flight(scan,trial);
  assert.match(a.label,/室内/);
  assert(Math.abs((a.x-.5)*(b.z-.5)-(a.z-.5)*(b.x-.5))>0);
  for(const open of [
    {changes:trial.changes.filter(b=>b[1]===-60),summary:{type:'bridge'}},
    {changes:trial.changes.filter(b=>b[1]!==-56)},
    {changes:house().changes.filter(b=>b[1]===-60||b[1]===-59||b[1]===-56)
      .map(([x,y,z,a,b])=>[x,Math.min(y,-58),z,a,b])}
  ]){
    const shots=flight(scan,open);
    assertClear(scan,open,shots);
    assert.match(shots[1].label,/近景/);
    assert.match(shots[3].label,/近景/);
  }
});
