import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStudy,researchGuide,study} from './research.mjs';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {webCommands} from './web-live.mjs';

test('research requires sources, keeps instructions separate, and archives evidence',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ax-research-'));
  try{
    const doc={layout:'宽55',facade:'双塔',interior:'三廊',checks:'入口',uncertainty:'按图推断',sources:[{url:'https://example.com/a',fact:'99米'}]};
    const output=await study('维也纳',dir,async(prompt,images,opts)=>{
      assert(opts.research);assert.equal(images.length,0);return JSON.stringify(doc);
    });
    assert.deepEqual(doc,output);assert.equal((await readdir(dir)).length,1);
    assert.match(researchGuide(output),/99米/);
    assert.doesNotMatch(researchGuide(output),/example.com/);
    for(const sources of [[],[{url:'file:///etc',fact:'a'}],[{url:'https://example.com'}]])
      assert.throws(()=>parseStudy(JSON.stringify({...doc,sources})));
  }finally{await rm(dir,{recursive:true,force:true})}
});
test('web preview cannot execute arbitrary plans or undo a receipt from another session',async()=>{
  const log=[];
  const web=webCommands(async(name,payload)=>{log.push(name);return {player:payload.player}});
  assert.deepEqual(await web({action:'selection',player:'Alex'}),{player:'Alex'});
  for(const action of ['build','undo'])await assert.rejects(web({action,id:'other'}),/本次/);
  assert.deepEqual(log,['selection']);
});
