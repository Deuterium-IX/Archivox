import test from 'node:test';
import assert from 'node:assert/strict';
import {settings,connection,scope} from './map-config.mjs';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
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
  await assert.rejects(connection(settings())('build',{}),/Read only/);
});
test('local Codex stdio tool can follow an explicit player on a configured bridge',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'archivox-map-test-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const token=randomBytes(20).toString('hex'),calls=[];
  const box={dimension:'minecraft:overworld',min:[0,60,0],max:[5,65,5]};
  const server=createServer(async(req,res)=>{
    if(req.headers.authorization!=='Bearer '+token)return res.writeHead(403).end();
    let text='';for await(const part of req)text+=part;
    const body=JSON.parse(text);calls.push(req.url);
    if(req.url==='/scan')assert.deepEqual(body,box);else assert.equal(body.player,'Builder2');
    res.end(JSON.stringify(req.url==='/scan'?{blocks:[[1,61,2,'minecraft:stone']]}:req.url==='/player'?{player:'Builder2',dimension:box.dimension}:box));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>server.close());
  const address='http://127.0.0.1:'+server.address().port;
  await writeFile(join(dir,'archivox-map.json'),JSON.stringify({server:address,player:'Builder2'}));
  const child=spawn(process.execPath,[join(import.meta.dirname,'map-mcp.mjs')],{cwd:dir,windowsHide:true,
    env:{...process.env,CODEX_HOME:dir,ARCHIVOX_HOME:dir,ARCHIVOX_MAP_ORIGIN:address,ARCHIVOX_MAP_TOKEN:token}});
  let out='';child.stdout.on('data',part=>out+=part);
  child.stdin.end([['tools/list',{}],['tools/call',{name:'read_selection'}]].map(([method,params],id)=>JSON.stringify({id,method,params,jsonrpc:'2.0'})).join('\n')+'\n');
  const [code]=await once(child,'close');assert.equal(code,0);
  assert(!out.includes(token));
  const [list,read]=out.trim().split('\n').map(s=>JSON.parse(s).result);
  assert.deepEqual(list.tools.map(t=>t.name),['read_selection','show_map']);
  const reply=JSON.parse(read.content[0].text);
  assert.equal(reply.player,'Builder2');
  assert.equal(reply.count,1);assert.equal(JSON.parse(await readFile(reply.path)).blocks.length,1);
  assert.deepEqual(calls,['/player','/selection','/player','/selection','/scan','/player','/selection']);
});
