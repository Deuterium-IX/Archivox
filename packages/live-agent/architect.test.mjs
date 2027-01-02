import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {designForSite} from './architect.mjs';
import {createWorker} from './wishes.mjs';

const box={dimension:'minecraft:overworld',min:[19000,63,19000],max:[19009,82,19009]};
const scan={...box,blocks:Array.from({length:100},(_,i)=>[19000+i%10,63,19000+Math.floor(i/10),'minecraft:grass_block'])};
const draft=JSON.stringify({title:'彩虹',ops:[['arch','orange_concrete',0,0,0,6,4,0]]});

test('Feedback repairs invalid geometry without passing absolute coordinates to the model',async()=>{
  const prompts=[];
  const result=await designForSite(scan,'彩虹',{generate:async p=>{
    prompts.push(p);
    return prompts.length===1?'{"ops":[["box","chest",0,0,0,2,2,2]]}':draft;
  }});
  assert.equal(result.attempt,2);
  assert(!prompts[0].includes('19000'));
  assert.match(prompts[1],/chest/);
});
test('Rejects executable text; no fallback to a template',async()=>{
  let calls=0;
  await assert.rejects(designForSite(scan,'建房',{generate:async()=>{calls++;return 'process.exit()'}}),/未通过/);
  assert.equal(calls,3);
});
test('Wish preview, build, and undo bind distinct command jobs and owner',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ax-wish-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let placed=[];
  const worker=createWorker({dir,review:async(_,images)=>{
    const n=images.length;
    for(const image of images)assert.equal(image.toString('ascii',1,4),'PNG');
    return JSON.stringify({
      ratings:images.map((_,i)=>({id:'V'+(i+1),beauty:95-i*5,fit:80,comment:'层次明确',suggestion:'增加侧翼'})),
      edits:[{parent:'V1',append:[['box',n===3?'stone':'quartz_block',0,0,1,1,0,1]]}]
    });
  },generate:async()=>JSON.stringify({candidates:[4,5,6].map(h=>({ops:[["arch","orange_concrete",0,0,0,6,h,0]]}))}),call:async(route,req)=>{
    if(route==='simulate')return {engine:'mock',trials:req.candidates.map(c=>({verified:true,undone:true,count:c.length}))};
    if(route==='scan')return {blocks:scan.blocks.concat(placed)};
    if(route==='reply'||route==='validate')return {};
    if(route==='build'){
      assert.equal(req.job,'two');
      placed=req.changes.map(([x,y,z,,s])=>[x,y,z,s]);
      return {id:req.id,count:placed.length};
    }
    assert.equal(route,'undo');
    assert.equal(req.job,'three');
    placed=[];
    return {id:req.id};
  }});
  const p=await worker({...box,job:'one',player:'a',action:'plan',wish:'彩虹'});
  assert.equal(p.trials.length,5);
  assert.equal(p.rounds,2);
  assert.equal(p.trials[0].visual.id,'V1');
  assert.match(await readFile(p.reportPath,'utf8'),/首选/);
  assert.match(await readFile(p.modelView,'utf8'),/<svg/);
  assert.equal(placed.length,0);
  await assert.rejects(worker({job:'x',player:'b',action:'build'}),/请先/);
  assert((await worker({job:'two',player:'a',action:'build'})).verified);
  await assert.rejects(worker({job:'y',player:'b',action:'undo'}),/没有/);
  await worker({job:'three',player:'a',action:'undo'});
  assert.equal(placed.length,0);
});
