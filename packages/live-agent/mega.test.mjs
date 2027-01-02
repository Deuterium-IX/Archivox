import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {runMega,splitMega} from './mega.mjs';

const air='minecraft:air',stone='minecraft:stone',grass='minecraft:short_grass';
const key=([x,y,z])=>[x,y,z].join();
const inside=(box,p)=>box.min.every((v,i)=>v<=p[i]&&box.max[i]>=p[i]);

async function fixture(t,blocks){
  const dir=await mkdtemp(join(tmpdir(),'mega-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const world=new Map(),history=new Map(),calls=[],protectedBoxes=[];
  const request=async(route,q)=>{
    calls.push([route,q.id]);
    if(route==='scan')return {protectedBoxes,blocks:[...world].map(([k,s])=>[...k.split(',').map(Number),s]).filter(p=>inside(q,p))};
    if(route==='simulate'){
      const snapshot=Buffer.from(q.base,'base64');
      for(const [i,b,a] of q.candidates[0]){
        assert.equal(snapshot.readUInt16LE(i*2),b);
        assert.equal(q.palette[b],air);
        assert.notEqual(q.palette[a],air);
      }
      return {engine:'test',trials:[{count:q.candidates[0].length,verified:true,undone:true}]};
    }
    if(route==='validate'||route==='build'){
      for(const p of q.changes){
        assert.equal(p[3],air);
        assert.ok(inside(q,p)&&!world.has(key(p))&&!protectedBoxes.some(box=>inside(box,p)));
      }
      if(route==='validate')return {valid:true,count:q.changes.length};
      for(const p of q.changes)world.set(key(p),p[4]);
      history.set(q.id,q.changes);
      return {id:q.id,count:q.changes.length};
    }
    assert.equal(route,'undo');
    const rows=history.get(q.id);
    for(const p of rows)assert.equal(world.get(key(p)),p[4]);
    for(const p of rows)world.delete(key(p));
    return {id:q.id,count:rows.length};
  };
  return {dir,world,history,calls,protectedBoxes,request,run:(action,opts={})=>runMega({dir,blocks,request,action,...opts})};
}

test('splits dense and sparse coordinates on both sides of zero under bridge budgets',()=>{
  const blocks=Array.from({length:131072},(_,i)=>[(i%64)-64,-64+(i>>12),i>>6&63,stone]);
  blocks.push([1000,319,1400,stone],[-64,0,0,stone],[-64,-1,0,'minecraft:lantern[hanging=true]']);
  const pieces=splitMega(blocks);
  assert.equal(pieces.reduce((n,p)=>n+p.blocks.length,0),blocks.length);
  for(const {min,max,blocks} of pieces){
    assert.ok(blocks.every(p=>inside({min,max},p)));
    assert.ok(blocks.length<=32768);
    assert.ok(min.reduce((n,v,i)=>n*(max[i]-v+1),1)<=262144);
    assert.ok([0,2].reduce((n,i)=>n*((max[i]>>4)-(min[i]>>4)+1),1)<=16);
  }
  assert.equal(pieces.at(-1).blocks[0][3],'minecraft:lantern[hanging=true]');
  assert.throws(()=>splitMega([blocks[0],blocks[0]]),/Duplicate/);
  for(const p of [[0,1,2,air],[0,320,0,stone],[1.5,2,0,stone]])assert.throws(()=>splitMega([p]),/Invalid/);
});

test('skips plants, matching pre-existing blocks and protected air, resumes and undoes in reverse',async t=>{
  const f=await fixture(t,[0,1,2,3,64,128].map(x=>[x,64,0,stone]));
  f.world.set('0,64,0',grass);f.world.set('1,64,0',stone);
  f.protectedBoxes.push({min:[2,64,0],max:[2,64,0]});
  const trial=await f.run('simulate');
  assert.equal(trial.simulated,3);assert.equal(trial.skipped,3);assert.equal(f.world.size,2);
  const first=await f.run('build',{limit:1});
  assert.equal(first.completed,1);assert.equal(first.verified,false);
  await assert.rejects(f.run('build',{dimension:'minecraft:other'}),/mismatch/);
  const built=await f.run('build');
  assert.equal(built.receipts[0],first.receipts[0]);assert.equal(built.placed,3);
  assert.equal(built.skipped,3);assert.ok(built.verified);
  const n=f.calls.length;
  await f.run('build');
  assert.equal(f.calls.length,n);
  const verified=await f.run('verify');
  assert.equal(verified.checked,3);assert.ok(verified.verified);
  const undone=await f.run('undo');
  assert.ok(undone.verified);assert.equal(undone.undone,3);
  assert.deepEqual(f.calls.filter(([r])=>r==='undo').map(([,id])=>id),built.receipts.reverse());
  assert.deepEqual([...f.world],[['0,64,0',grass],['1,64,0',stone]]);
  const events=(await readFile(join(f.dir,'events.jsonl'),'utf8')).trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(events.at(-1).action,'undo');
});

test('local repair only restores missing owned blocks and never overwrites another builder',async t=>{
  const f=await fixture(t,[0,1,2,3].map(x=>[x,64,0,stone]));
  f.world.set('0,64,0',grass);
  await f.run('build');
  f.world.delete('0,64,0');f.world.delete('1,64,0');f.world.delete('2,64,0');
  f.world.set('3,64,0',grass);
  const check=await f.run('verify');
  assert.equal(check.mismatches,3);
  const local=await f.run('repair',{region:{min:[0,64,0],max:[1,64,0]}});
  assert.equal(local.repaired,1);assert.equal(f.world.size,2);
  const rest=await f.run('repair');
  assert.equal(rest.repaired,1);assert.equal(rest.mismatches,1);
  assert.equal(f.world.get('3,64,0'),grass);
  await assert.rejects(f.run('undo'),/conflict/);
  f.world.set('3,64,0',stone);
  assert.ok((await f.run('undo')).verified);assert.equal(f.world.size,0);
});

test('recover lost responses without reissuing applied writes',async t=>{
  const f=await fixture(t,[[0,64,0,stone]]);
  for(const action of ['build','undo']){
    await assert.rejects(f.run(action,{request:async(r,q)=>{
      const reply=await f.request(r,q);
      if(r===action)throw Error('lost reply');
      return reply;
    }}),/lost reply/);
    assert.ok((await f.run(action)).verified);
    assert.equal(f.calls.filter(([r])=>r===action).length,1);
  }
  assert.equal(f.world.size,0);
});

test('fail closed on failed simulation and interrupted mixed results',async t=>{
  const f=await fixture(t,[[0,64,0,stone],[1,64,0,stone]]);
  await assert.rejects(f.run('build',{request:(r,q)=>r==='simulate'?{trials:[]}:f.request(r,q)}),/Simulation failed/);
  assert.equal(f.history.size,0);
  await assert.rejects(f.run('build',{request:(r,q)=>{
    if(r==='build'){f.world.set('0,64,0',stone);throw Error('interrupted')}
    return f.request(r,q);
  }}),/interrupted/);
  await assert.rejects(f.run('build'),/Ambiguous/);
  assert.equal(f.history.size,0);
});

test('failed readback cannot become success by merely resuming, repair is verified',async t=>{
  const f=await fixture(t,[[0,64,0,stone]]);
  await assert.rejects(f.run('build',{request:async(r,q)=>{
    const reply=await f.request(r,q);
    if(r==='build')f.world.clear();
    return reply;
  }}),/Readback/);
  await assert.rejects(f.run('build'),/Readback/);
  const restored=await f.run('repair');
  assert.equal(restored.repaired,1);
  assert.ok((await f.run('build')).verified);
  assert.ok((await f.run('undo')).verified);
});
