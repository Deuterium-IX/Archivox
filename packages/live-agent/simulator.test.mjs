import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SimWorld,assess} from './simulator.mjs';
import {plan,planBridge} from './planner.mjs';
import {planDistrict} from './district.mjs';

const air='minecraft:air',stone='minecraft:stone',dirt='minecraft:dirt';
const flat=()=>({dimension:'minecraft:overworld',min:[-16,-61,-16],max:[15,-25,15],
  blocks:Array.from({length:1024},(_,i)=>[i%32-16,-61,(i>>5)-16,'minecraft:grass_block[snowy=false]'])});

test('Immutable branch heads, signed chunk seams, snapshots, rollback and net diff',()=>{
  const scan=flat(),root=new SimWorld(scan),a=root.branch(),b=root.branch();
  const rows=[[-16,-60,-16,air,dirt],[-1,-60,-1,air,stone],[0,-60,0,air,dirt],[15,-25,15,air,stone]];
  a.apply(rows);
  const child=a.branch();
  a.rollback();
  assert.deepEqual(a.snapshot(),scan);
  assert.deepEqual(b.snapshot(),scan);
  assert.deepEqual(root.snapshot(),scan);
  rows[0][4]=stone;
  assert.equal(child.get(-16,-60,-16),dirt);
  assert.equal(child.get(15,-25,15),stone);
  assert.equal(child.get(15,-24,15),undefined);
  child.apply([[-16,-60,-16,dirt,air]]);
  assert.deepEqual(child.diff(),rows.slice(1));
  assert.equal(child.rollback().diff().length,4);
  const saved=child.snapshot();
  saved.blocks[0][3]=stone;
  saved.min[0]=1;
  assert.equal(child.get(-16,-61,-16),'minecraft:grass_block[snowy=false]');
  assert.equal(child.verify(new SimWorld(child.snapshot()).snapshot()).verified,true);
});
test('Batch failure is atomic even on the last cell',()=>{
  const scan=flat();
  scan.protectedBoxes=[{min:[1,-60,2],max:[4,-40,5]}];
  const world=new SimWorld(scan),first=[0,-60,0,air,stone];
  for(const bad of [first,[1,-60,2,air,stone],[16,-60,0,air,stone],[-1,-61,0,air,dirt]]){
    assert.throws(()=>world.apply([first,bad]));
    assert.equal(world.get(0,-60,0),air);
    assert.deepEqual(world.diff(),[]);
  }
});
test('Verification catches unplanned changes, missing blocks and conflicting properties',()=>{
  const world=new SimWorld(flat()).apply([[0,-60,0,air,'minecraft:oak_log']]);
  const {blocks}=world.snapshot();
  blocks.at(-1)[3]='minecraft:oak_log[axis=y]';
  assert(world.verify(blocks).verified);
  blocks.at(-1)[3]='minecraft:oak_log[axis=x]';
  blocks.splice(2,1);
  blocks.push([1,-60,1,dirt]);
  assert.equal(world.verify(blocks).mismatches,3);
});
test('Repair opens planned doorway, original scan and draft remain unchanged',()=>{
  const scan=flat(),p=plan(scan,'小屋');
  const [x,y,z]=p.summary.origin;
  const rows=p.changes.concat([[x+3,y+1,z,air,stone],[x+3,y+2,z,air,stone]]);
  const failed=assess(scan,rows,p.summary,{repair:false});
  assert.equal(failed.metrics.reachableEntrances,0);
  const result=assess(scan,rows,p.summary);
  assert.deepEqual(result.changes,p.changes);
  assert.equal(result.metrics.reachableEntrances,1);
  assert(result.score>failed.score);
  assert.equal(result.repairs.length,1);
  assert.equal(rows.length,p.changes.length+2);
  assert.deepEqual(scan,flat());
});
test('No door cut through an existing block or a protected supporting column',()=>{
  const scan=flat(),p=plan(scan,'小屋'),[x,y,z]=p.summary.origin;
  scan.blocks.push([x+3,y+1,z,'minecraft:chest']);
  const a=assess(scan,p.changes,p.summary);
  assert.equal(a.metrics.reachableEntrances,0);
  assert.equal(a.repairs.length,0);
  const row=[-12,-58,-12,air,stone];
  assert.equal(assess(scan,[row]).metrics.floating,0);
  scan.protectedBoxes=[{min:[-12,-59,-12],max:[-12,-59,-12]}];
  assert.equal(assess(scan,[row]).metrics.floating,1);
  assert.throws(()=>assess(scan,[[-1,-61,0,'minecraft:grass_block[snowy=false]',air]]),/空气/);
});
test('Separate terrain and structure simulations merge into an exactly replayable final delta',()=>{
  const scan=flat(),cut=[[0,-61,0,'minecraft:grass_block[snowy=false]',dirt],[0,-60,0,air,stone]];
  const terrain=assess(scan,cut,{type:'sculpt'});
  const world=new SimWorld(scan).apply(terrain.changes);
  const branch=world.branch().apply([[0,-59,0,air,'minecraft:bricks']]);
  assert.equal(world.get(0,-59,0),air);
  assert(new SimWorld(scan).apply(branch.diff()).verify(branch.snapshot()).verified);
});
test('Both river banks and every district doorway need to be accessible',()=>{
  const scan=flat();
  const spec=JSON.parse(readFileSync(new URL('../../examples/live-agent/district.json',import.meta.url))).district;
  const town=planDistrict(scan,spec);
  assert.equal(assess(scan,town.changes,town.summary).metrics.reachableEntrances,4);
  for(const block of scan.blocks)if(block[0]>=-6&&block[0]<=5)block[3]='minecraft:water';
  const bridge=planBridge(scan);
  assert.equal(assess(scan,bridge.changes,bridge.summary).metrics.reachableEntrances,2);
  const broken=bridge.changes.filter(([x])=>x!==0);
  assert.equal(assess(scan,broken,bridge.summary).metrics.reachableEntrances,1);
});
test('Equal-cost candidates differ by silhouette and actual traversable surfaces',()=>{
  const scan=flat();
  const solid=(x,y)=>[x,y,0,air,stone];
  const level=[solid(0,-60),solid(1,-60),solid(2,-60),solid(3,-60)];
  const split=[solid(0,-60),solid(1,-60),solid(6,-60),solid(7,-60)];
  const stepped=[solid(0,-60),solid(1,-60),solid(2,-60),solid(2,-59)];
  assert(assess(scan,level).score>assess(scan,split).score);
  assert(assess(scan,stepped).score>assess(scan,level).score);
  assert.equal(assess(scan,split).metrics.surfaces,2);
});
test('Elevation transitions influence terrain ranking independent of change count',()=>{
  const scan=flat(),summary={type:'sculpt',style:'raise'};
  const gentle=[[0,-60,0,air,dirt],[1,-60,0,air,dirt]];
  const cliff=[[0,-60,0,air,dirt],[0,-59,0,air,dirt]];
  const a=assess(scan,gentle,summary),b=assess(scan,cliff,summary);
  assert.equal(a.metrics.steepened,0);
  assert.equal(b.metrics.steepened,4);
  assert(a.score>b.score);
});
