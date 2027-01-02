import test from 'node:test';
import assert from 'node:assert/strict';
import {compete} from './trials.mjs';

const scan={dimension:'minecraft:overworld',min:[19000,63,19000],max:[19009,82,19009],
  blocks:Array.from({length:100},(_,i)=>[19000+i%10,63,19000+Math.floor(i/10),'minecraft:grass_block'])};
const generate=async()=>JSON.stringify({candidates:[4,5,6].map(h=>({title:'初稿',ops:[['arch','orange_concrete',0,0,0,6,h,0]]}))});
function mock(log){
  return async(route,data)=>{
    log.push(route);
    if(route==='validate'){assert.equal(data.terrain,false);return {}}
    assert.equal(route,'simulate');
    return {engine:'mock',trials:data.candidates.map(c=>({verified:true,undone:true,count:c.length}))};
  };
}
function ratings(images){
  return images.map((_,i)=>({id:'V'+(i+1),beauty:40+i*10,fit:70+i,comment:'正面色调温暖，背面平直',suggestion:'增加灯光'}));
}
test('Visual revisions are audited and re-rendered. Final judge receives only images and wish',async()=>{
  const log=[],seen=[];
  const result=await compete(scan,'彩虹',{call:mock(log),generate,review:async(prompt,images)=>{
    assert(!prompt.includes('19000'));
    assert.equal(new Set(images.map(b=>b.toString('base64'))).size,images.length);
    seen.push(images.length);
    if(images.length===5)assert(!prompt.includes('orange_concrete'));
    const parent='V'+images.length;
    return JSON.stringify({ratings:ratings(images),edits:[
      {parent,append:[['box','chest',0,0,0,0,0,0]]},
      {parent,terrain:true,append:[['box','glowstone',0,0,images.length-2,1,0,images.length-2]]}
    ]});
  }});
  assert.deepEqual(seen,[3,4,5]);
  assert.equal(log.filter(r=>r==='validate').length,5);
  assert.equal(log.filter(r=>r==='simulate').length,3);
  assert.equal(result.best.visual.parent,'V4');
  assert.equal(result.best.visual.id,'V5');
  assert.equal(result.best.design.terrain,undefined);
  assert.equal(result.best.history.length,1);
  assert.equal(result.candidates.at(-1).history.length,3);
});
test('Invalid or incomplete image ratings cannot degrade into structural-only approval',async()=>{
  const log=[];
  let calls=0;
  await assert.rejects(compete(scan,'彩虹',{call:mock(log),generate,review:async(_,images)=>{
    const rows=ratings(images);
    if(++calls===1)rows[0].beauty=101;
    else rows[1].id=rows[0].id;
    return JSON.stringify({ratings:rows});
  }}),/停止施工/);
  assert.equal(calls,2);
  assert(!log.includes('build'));
});
