import test from 'node:test';
import assert from 'node:assert/strict';
import {compete,simulateCandidate,sameSite} from './trials.mjs';

const scan={dimension:'minecraft:overworld',min:[-8,-5,-8],max:[7,16,7],
  blocks:Array.from({length:1536},(_,i)=>[i%16-8,(i>>8)-5,(i>>4)%16-8,i<1280?'minecraft:dirt':'minecraft:grass_block[snowy=false]'])};
const drafts=[6,5,4].map(radius=>({title:'茶室'+radius,sculpt:{mode:'lower',radius,amount:1,feather:0},
  ops:[['shell','oak_planks',0,0,0,4,4,4]]}));
const generate=async()=>JSON.stringify({candidates:drafts});
const call=async(route,req)=>{
  if(route==='validate'){assert(req.terrain);return {}}
  assert.equal(route,'simulate');
  const buf=Buffer.from(req.base,'base64');
  return {engine:'mock',trials:req.candidates.map(rows=>{
    for(const [i,old] of rows)assert.equal(buf.readUInt16LE(i*2),old);
    return {verified:true,undone:true,count:rows.length};
  })};
};
test('Merged terrain and closed dwelling are repaired, ranked, then checked against baseline',async()=>{
  const result=await compete(scan,'茶室',{call,terrain:true,generate});
  assert.equal(result.candidates.length,3);
  for(const t of result.candidates){
    assert(t.repairs.length&&t.score>t.preScore);
    assert(t.score<=result.best.score);
    assert(t.summary.land.cut>0);
  }
  assert(sameSite(scan,result));
  assert(!sameSite({...scan,protectedBoxes:[{min:scan.min,max:scan.max}]},result));
});
test('Rejects implicit earthwork, missing house, duplicates and failed native undo',async()=>{
  assert.throws(()=>simulateCandidate(scan,'茶室',drafts[0]),/未授权/);
  assert.throws(()=>simulateCandidate(scan,'茶室',{sculpt:drafts[0].sculpt},{terrain:true}),/建筑/);
  await assert.rejects(compete(scan,'茶室',{call,terrain:true,generate:async()=>JSON.stringify(drafts[0])}),/不足两个/);
  await assert.rejects(compete(scan,'茶室',{terrain:true,generate,call:async(...args)=>{
    const r=await call(...args);
    if(r.trials)r.trials[1].undone=false;
    return r;
  }}),/试建未通过/);
});
test('A two-block porch must not conceal an inaccessible room',()=>{
  const t=simulateCandidate(scan,'茶室',{ops:[
    ['box','stone',0,0,0,8,0,8],
    ['shell','oak_planks',1,0,2,7,4,8]
  ]});
  assert.equal(t.metrics.reachableRatio,1);
  assert.equal(t.repairs.length,1);
  assert(t.score>t.preScore);
});
