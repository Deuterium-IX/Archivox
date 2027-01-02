import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startStudio,validate} from './server.mjs';

test('server forwards only allowed task fields',()=>{
  const request={action:'plan',wish:'研究 钟楼',dimension:'minecraft:overworld',min:[1,-60,3],max:[4,-55,6]};
  assert.deepEqual(validate({...request,id:123,token:'ignored'}),request);
  for(const bad of [{action:'exec'},{wish:'a\nb'},{max:[-2,3,4]},{min:[1,2,'3']},{action:'undo',id:'not a receipt'}]){
    assert.throws(()=>validate({...request,...bad}));
  }
});

test('loopback only, cross-site rejection, scan, plan and explicit build/undo',async t=>{
  const calls=[];
  const port=19779;
  const id='01234567-0000-0000-0000-000000000000';
  const server=await startStudio({port,command:async data=>{calls.push(data);return {id,action:data.action}}});
  t.after(()=>server.close());
  const origin='http://127.0.0.1:'+port;
  const post=(data,extra={})=>fetch(origin+'/command',{method:'POST',headers:{origin,'content-type':'application/json','x-archivox':'studio',...extra},body:JSON.stringify(data)});
  const html=await (await fetch(origin+'/')).text();
  for(const id of ['workflow','mountain','liveTools','photos','review'])assert.ok(html.includes('id="'+id+'"'));
  assert.doesNotMatch(html,/127\.0\.0\.1:(4194|18779)|原版控制台/);
  assert.equal(server.address().address,'127.0.0.1');
  assert.equal((await post({action:'status'},{origin:'https://example.org'})).status,403);
  assert.equal((await post({action:'status'},{'x-archivox':''})).status,403);
  assert.equal((await fetch(origin+'/server.mjs')).status,404);
  assert.equal((await fetch(origin+'/v1/design.json')).status,404);
  const box={dimension:'minecraft:overworld',min:[1,2,3],max:[4,5,6]};
  for(const data of [{action:'selection',player:'AxCamera'},{action:'scan',...box},{action:'plan',...box,wish:'教堂'},{action:'build',id},{action:'undo',id}]){
    assert.equal((await (await post(data)).json()).action,data.action);
  }
  assert.equal(calls.length,5);
});
