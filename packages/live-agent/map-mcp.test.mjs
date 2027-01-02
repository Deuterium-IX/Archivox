import test from 'node:test';
import assert from 'node:assert/strict';
import {settings,scope} from './map-config.mjs';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {personal} from './personal-map.mjs';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

test('map configuration isolates servers and players, refuses unsafe endpoints',async()=>{
  assert.deepEqual(settings(),{server:'local',player:''});
  assert.equal(settings({server:'https://map.example.com/'}).server,'https://map.example.com');
  for(const server of ['http://map.example.com','http://localhost.evil:77','https://secret@map.example.com','https://map.example.com/?t=x','file:///'])assert.throws(()=>settings({server}));
  assert.throws(()=>settings({player:'@a'}));
  assert.notEqual(scope(settings()),scope(settings({player:'Friend'})));

});
test('local Codex stdio tool can follow an explicit player on a configured bridge',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'archivox-map-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const token=randomBytes(20).toString('hex'),calls=[];
  const box={dimension:'minecraft:overworld',min:[0,60,0],max:[5,65,5]};
  const server=createServer(async(req,res)=>{
    let text='';for await(const part of req)text+=part;
    const body=JSON.parse(text);calls.push(req.url);
    const identity={player:'Builder2',uuid:'test-uuid'};
    if(req.url==='/map/pair'){
      assert.equal(body.player,'Builder2');
      return res.end(JSON.stringify({...identity,token}));
    }
    if(req.headers.authorization!=='Bearer '+token)return res.writeHead(401).end('{}');
    if(req.url==='/map/materials')return res.writeHead(404).end('{}');
    assert.deepEqual(body,{});
    res.end(JSON.stringify(req.url==='/map/scan'?{...box,blocks:[[1,61,2,'minecraft:stone']]}:{...identity,...box}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const address='http://127.0.0.1:'+server.address().port;
  await writeFile(join(dir,'archivox-map.json'),JSON.stringify({server:address,player:'Builder2'}));
  const client=await personal({server:address,player:'Builder2'},{home:dir});
  assert.equal(client.status().paired,false);
  await client.operation('pair',{code:'123456abcdef'});
  await client.tick();calls.length=0;
  const child=spawn(process.execPath,[join(import.meta.dirname,'map-mcp.mjs')],{cwd:dir,windowsHide:true,
    env:{...process.env,CODEX_HOME:dir,ARCHIVOX_HOME:dir}});
  let out='';child.stdout.on('data',part=>out+=part);
  child.stdin.end([['tools/list',{}],['tools/call',{name:'read_selection',arguments:{wish:'神社'}}],['tools/call',{name:'read_selection',arguments:{expectedRevision:'stale'}}]].map(([method,params],id)=>JSON.stringify({id,method,params,jsonrpc:'2.0'})).join('\n')+'\n');
  const [code]=await once(child,'close');assert.equal(code,0);
  assert(!out.includes(token));
  const [list,read,stale]=out.trim().split('\n').map(s=>JSON.parse(s).result);
  assert.deepEqual(list.tools.map(t=>t.name),['read_selection','search_materials','show_map']);
  assert.equal(list.tools[0].inputSchema.properties.wish.type,'string');
  assert.equal(list.tools[1].inputSchema.properties.offset.minimum,0);
  const reply=JSON.parse(read.content[0].text);
  assert.equal(reply.player,'Builder2');
  assert(stale.isError);assert.match(stale.content[0].text,/已改变/);
  assert.equal(reply.count,1);assert.equal(JSON.parse(await readFile(reply.path)).blocks.length,1);
  assert.deepEqual(calls,['/map/live','/map/scan','/map/live','/map/materials','/map/live','/map/scan','/map/live']);
});
test('private live map, shared static snapshot, return to live, player isolation',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'ax-private-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const server='http://127.0.0.1:18765';
  const box={min:[0,0,0],max:[3,4,5],dimension:'minecraft:overworld'};
  let live='stone',saved,missing=false;
  const call=async(origin,route,body,token)=>{
    if(route==='pair')return {uuid:'abc',player:'A',token:'local-test'};
    assert.equal(token,'local-test');
    if(route==='list')return {items:[saved.info]};
    if(route==='save'){
      assert.deepEqual(body.path,['村庄','港口']);
      saved={info:{...body,ownerName:'B',ownerUuid:'not-abc',version:'v1',id:'01234567-0000-4000-8000-000000000001'},state:live};
      return saved.info;
    }
    if(route==='history')return {entries:[],cursor:0,revision:saved.info.id};
    if(route==='compare'){assert.deepEqual([body.from,body.to],[0,1]);return {added:1}}
    if(route==='undo'||route==='redo'){
      assert.equal(body.animation,'cinematic');
      assert.deepEqual(Object.keys(body),['id','revision','animation']);
      return {count:1};
    }
    if(route==='lock'){
      assert.deepEqual(body,{id:saved.info.id,version:'v1'});
      return saved.info.lock={leaseId:'secret-lease',holder:'A',mine:true,expiresAt:Date.now()+120000};
    }
    if(['renew','unlock'].includes(route)){
      assert.equal(body.leaseId,'secret-lease');
      if(route==='renew')return saved.info.lock;
      delete saved.info.lock;return {ok:true};
    }
    if(route==='refresh'){assert.deepEqual(body,{id:saved.info.id,version:'v1'});return saved.info}
    if(missing&&body.id)throw Error('Unavailable');
    if(route==='live')return body.id?saved.info:{...box,uuid:'abc',player:'A'};
    if(route==='scan')return {...box,version:body.id?saved.info.version:undefined,blocks:[[1,1,1,'minecraft:'+(body.id?saved.state:live)]]};
    throw Error('Unsupported request');
  };
  const open=player=>personal({server,player},{home:dir,call});
  const f=await open('A');
  await f.operation('pair',{code:'012345abcdef'});await f.tick();
  const revision=f.status().revision;
  await assert.rejects(f.operation('lock',{revision}),/保存实时/);
  await assert.rejects(f.operation('save',{revision:'old'}));
  const row=await f.operation('save',{revision,name:'码头',path:['村庄','港口']});
  live='sand';
  await f.operation('switch',{id:row.id});await f.tick();
  assert.equal(f.get('source').blocks[0][3],'minecraft:stone');
  const source=f.get('source');
  assert.equal(source.mode,'snapshot');
  assert.equal(source.viewer,'A');
  assert.equal(source.owner,'B');
  assert.equal(source.selectionName,'码头');
  assert.deepEqual(source.folders,['村庄','港口']);
  assert.equal(f.status().active.canManage,false);
  await assert.rejects(f.operation('lock',{revision:'old'}),/核对/);
  await f.operation('lock',{revision:f.status().revision});
  assert.equal(f.status().holding,true);
  const params={id:row.id,revision:row.id,animation:'cinematic'};
  assert.equal((await f.operation('history',params)).animation,'dynamic');
  await assert.rejects(f.operation('animation',{...params,animation:'invalid'}),/模式/);
  await f.operation('animation',params);
  assert.equal((await f.operation('history',params)).animation,'cinematic');
  assert.equal((await f.operation('compare',{...params,from:0,to:1})).added,1);
  for(const action of ['undo','redo']){
    assert((await f.operation(action,{...params,changes:['untrusted']})).ok);
    await f.tick();
  }
  assert(!JSON.stringify(f.status()).includes('secret-lease'));
  await assert.rejects(f.operation('switch',{id:null}),/结束编辑/);
  await f.operation('renew');
  await f.operation('unlock');
  assert.equal(f.status().holding,false);
  for(const action of ['undo','redo','animation'])await assert.rejects(f.operation(action,params),/锁定/);
  await f.operation('refresh',{id:row.id,version:'v1',ownerName:'attacker'});await f.tick();
  for(const op of ['edit','delete'])await assert.rejects(f.operation(op,{id:row.id,version:'v1'}),/仅创建者/);
  await assert.rejects(f.operation('save',{revision:f.status().revision}));
  const other=await open('B');
  await assert.rejects(other.operation('library'));
  missing=true;
  const unavailable=await open('A');await unavailable.tick();
  assert.equal(unavailable.status().active.id,row.id);
  assert.equal(unavailable.get('source'),null);
  missing=false;
  const mcp=await open('A');await mcp.tick();
  assert.equal(mcp.get('source').mode,'snapshot');
  await mcp.operation('switch',{id:null});await mcp.tick();
  assert.equal(mcp.get('source').blocks[0][3],'minecraft:sand');
});
test('creator can manage the active snapshot with conflict protection and explicit return to live',async t=>{
  const home=await mkdtemp(join(tmpdir(),'ax-owner-'));
  t.after(()=>rm(home,{recursive:true,force:true}));
  const id='01234567-0000-4000-8000-000000000001';
  const box={dimension:'minecraft:overworld',min:[1,60,1],max:[4,64,4]};
  let item={...box,id,ownerUuid:'me',ownerName:'Mine',version:'v1',name:'A',path:['库']};
  const f=await personal({server:'http://127.0.0.1:18765'},{home,call:async(_,route,body)=>{
    if(route==='pair')return {player:'Mine',uuid:'me',token:'fixture'};
    if(route==='live')return body.id?item:{...box,uuid:'me'};
    if(route==='scan')return {...(body.id?item:box),blocks:[]};
    assert.equal(body.version,item.version);
    if(route==='edit')return item={...item,...body,version:'v2'};
    if(route==='refresh')return item={...item,version:'v3'};
    if(route==='delete')return {ok:true};
    throw Error(route);
  }});
  await f.operation('pair',{code:'012345abcdef'});await f.tick();
  await f.operation('switch',{id});await f.tick();
  const revision=f.get('source').revision;
  assert.equal(f.status().active.canManage,true);
  await f.operation('edit',{id,version:'v1',name:'B',path:['水岸'],replace:false});await f.tick();
  assert.equal(f.get('source').selectionName,'B');
  assert.notEqual(f.get('source').revision,revision);
  await assert.rejects(f.operation('delete',{id,version:'v1'}),/已更新/);
  await f.operation('refresh',{id,version:'v2'});await f.tick();
  assert.equal(f.get('source').snapshotVersion,'v3');
  await f.operation('delete',{id,version:'v3'});await f.tick();
  assert.equal(f.get('source').mode,'live');
});
