// Dedicated disposable 1.21.1 flat server only. Run from the repository root.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {text} from 'node:stream/consumers';
import {catalog,createAgent,request} from './live.mjs';
import {createSchematic,encodeSchematic} from '../schematic/src/sponge.ts';
import {writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.ARCHIVOX_PORT,'18767','Use the isolated flat test server on port 18767');
const box={dimension:'minecraft:overworld',min:[0,-61,0],max:[31,-40,31]};
const init=await request('scan',box);
assert.equal(init.blocks.length,1024,'Expected a clean 32x32 grass plot');
assert(init.blocks.every(([,y,,s])=>y===-61 && s.startsWith('minecraft:grass_block')));
await assert.rejects(request('scan',box,{...process.env,ARCHIVOX_TOKEN:randomUUID()}),/Unauthorized/);
const row=[0,-60,0,'minecraft:air','minecraft:stone'];
for (const [change,match] of [
  [[32,...row.slice(1)],/Outside selection/],
  [[...row.slice(0,4),'minecraft:chest'],/Protected/],
  [[0,-61,...row.slice(2)],/Conflict/]
]) await assert.rejects(request('build',{...box,changes:[change]}),match);
console.log('Auth, bounds, block whitelist and collision checks passed');
const home='.archivox-live/smoke';
await mkdir(home+'/inbox',{recursive:true});
const child=spawn(process.execPath,['packages/live-agent/mcp.mjs'],{
  env:{...process.env,ARCHIVOX_HOME:home,CODEX_HOME:home},windowsHide:true,stdio:['pipe','pipe','inherit']
});
child.stdin.end([
  {id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'smoke',version:'1'}}},
  {method:'notifications/initialized'},
  {id:2,method:'tools/list'},
  {id:3,method:'tools/call',params:{name:'scan_region',arguments:box}}
].map(msg=>JSON.stringify({jsonrpc:'2.0',...msg})+'\n').join(''));
const replies=(await text(child.stdout)).trim().split(/\r?\n/).map(line=>JSON.parse(line));
assert.deepEqual(replies.map(r=>r.id),[1,2,3]);
assert.equal(replies[0].result.serverInfo.name,'archivox-live');
assert.deepEqual(replies[1].result.tools.map(t=>t.name),catalog.map(t=>t.name));
assert(!replies[2].result.isError,replies[2].result.content[0].text);
console.log(JSON.parse(replies[2].result.content[0].text));

// A fresh MCP process has no paired player or locked snapshot. Use the same
// isolated test agent as the CLI demo for the placement/read-back round trip.
const tool=createAgent(request,home);
const bytes=await encodeSchematic(createSchematic({width:2,height:1,length:1}),[
  {x:0,y:0,z:0,state:'minecraft:stone'},{x:1,y:0,z:0,state:'minecraft:oak_log[axis=x]'}
]);
await writeFile(home+'/inbox/test.schem',bytes);
for (const design of [{wish:'建一座中世纪城堡'},{schematic:'test.schem'}]) {
  const p=await tool('generate_plan',{...box,...design});
  console.log(p.preview,p.count,p.origin);
  assert.equal((await tool('validate_build',{id:p.id})).count,p.count);
  assert.deepEqual((await request('scan',box)).blocks,init.blocks);
  const receipt=await tool('execute_build',{id:p.id});
  console.log(receipt);
  try {
    assert(receipt.verified);
    assert.equal(receipt.count,p.count);
    await assert.rejects(tool('execute_build',{id:p.id}),/expired/);
    assert.equal((await request('scan',box)).blocks.length,1024+p.count);
  } finally {
    assert.equal((await tool('undo_build',{id:receipt.id})).count,p.count);
  }
  assert.deepEqual((await request('scan',box)).blocks,init.blocks);
  await assert.rejects(tool('undo_build',{id:receipt.id}),/undone/);
}
console.log('PASS: MCP scan; demo wish, Archivox schematic, placement, verification and undo');
