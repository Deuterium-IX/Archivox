import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {decodeSchematic} from '../schematic/src/sponge.ts';
import {createAgent} from './live.mjs';

const box={dimension:'minecraft:overworld',min:[-5,63,-5],max:[5,80,5]};
async function setup(t) {
  const dir=await mkdtemp(join(tmpdir(),'ax-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const blocks=Array.from({length:121},(_,i)=>[i%11-5,63,Math.floor(i/11)-5,'minecraft:grass_block']);
  const writes=[];
  const call=createAgent(async (route,req)=>{
    if(route==='scan')return {blocks};
    if(route==='validate')return {valid:true};
    if(route==='build'){
      writes.push(req);
      return {id:req.id,count:req.changes.length};
    }
    throw Error('Unexpected request');
  },dir);
  return {call,writes,blocks,dir};
}

test('A changed site invalidates the preview without sending writes',async t=>{
  const {call,blocks,writes}=await setup(t);
  const {id}=await call('generate_plan',{...box,wish:'中式亭子'});
  blocks.push([0,64,0,'minecraft:chest']);
  await assert.rejects(call('execute_build',{id}),/Region changed/);
  assert.equal(writes.length,0);
});
test('An Agent design round-trips to Sponge and missing placements are reported',async t=>{
  const {call,writes}=await setup(t);
  const {id,schematicPath}=await call('generate_plan',{...box,blocks:[[1,1,1,'minecraft:oak_log[axis=x]']]});
  const doc=await decodeSchematic(await readFile(schematicPath));
  assert.equal(doc.blocks[0].state,'minecraft:oak_log[axis=x]');
  const result=await call('execute_build',{id});
  assert.equal(result.id,id);
  assert.equal(result.verified,false);
  assert.equal(result.mismatches,1);
  await assert.rejects(call('execute_build',{id}),/expired/);
  assert.equal(writes.length,1);
});
test('Import is limited to inbox filenames',async t=>{
  const {call}=await setup(t);
  await assert.rejects(call('generate_plan',{...box,schematic:'../outside.schem'}),/filename/);
});
test('Sponge import accepts supported namespaces only',async t=>{
  const {call,dir}=await setup(t);
  await mkdir(join(dir,'inbox'));
  for(const id of ['yuushya:black_bricks','other:unverified']){
    const {schematicPath}=await call('generate_plan',{...box,blocks:[[0,0,0,id]]});
    await copyFile(schematicPath,join(dir,'inbox','mod.schem'));
    const read=call('generate_plan',{...box,schematic:'mod.schem'});
    if(id.includes('unverified'))await assert.rejects(read,/static schematic/);
    else assert.equal((await read).materials[id],1);
  }
});
