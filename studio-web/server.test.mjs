import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {startStudio} from './server.mjs';
import {follower,atomic,compose} from './follow.mjs';

const box={dimension:'minecraft:overworld',min:[1,2,3],max:[4,5,6]};
const actor={player:'User',dimension:box.dimension};
test('read-only loopback viewer rejects every command, alternate origins and unknown files',async t=>{
  const port=19779,origin='http://127.0.0.1:'+port;
  const server=await startStudio({port,feed:follower({call:async()=>{throw Error('offline')}})});
  t.after(()=>server.close());
  const html=await (await fetch(origin+'/')).text();
  assert.match(html,/id="view"/);
  assert.doesNotMatch(html,/textarea|施工|工作流程|原版控制台/);
  assert.equal(server.address().address,'127.0.0.1');
  assert.equal((await fetch(origin+'/sync',{headers:{origin:'https://example.org'}})).status,403);
  for(const path of ['/server.mjs','/v1/design.json','/source/site.json'])assert.equal((await fetch(origin+path)).status,404);
  for(const action of ['scan','plan','build','undo','massing']){
    const response=await fetch(origin+'/command',{method:'POST',headers:{origin,'content-type':'application/json','x-archivox':'studio'},body:JSON.stringify({action})});
    assert.equal(response.status,405);
  }
});
test('stable selection, overlays, mid-scan changes and operator limits',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ax-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  let selection=box,reads=0,change=false;
  const feed=follower({dir,call:async route=>{
    if(route==='player')return actor;
    if(route==='selection')return selection;
    assert.equal(route,'scan');reads++;
    if(change)selection=box;
    return {blocks:[[1,2,3,'minecraft:stone']]};
  }});
  await feed.tick();assert.equal(reads,0);
  await feed.tick();assert.equal(reads,1);
  const source=JSON.parse(await readFile(join(dir,'selection.json')));
  const preview={base:source.revision,blocks:[[1,2,3,'minecraft:air'],[1,3,3,'minecraft:glass']]};
  await atomic(join(dir,'preview.json'),JSON.stringify(preview));await feed.tick();
  assert.deepEqual(feed.get('proposal').blocks,[preview.blocks[1]]);
  assert.deepEqual(feed.get('source'),source);
  assert.throws(()=>compose(source,{...preview,blocks:[[1,9,3,'minecraft:stone']]}));
  selection={...box,max:[9,4,6]};change=true;
  await feed.tick();await feed.tick();assert.equal(feed.get('source'),null);
  selection={...box,max:[500,500,500]};await feed.tick();
  assert.equal(reads,2);assert.match(feed.status().message,/过大/);
});
