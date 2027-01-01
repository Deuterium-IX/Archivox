// Dedicated disposable 1.21.1 flat server only. Run from the repository root.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {request} from './live.mjs';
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
  env:{...process.env,ARCHIVOX_HOME:home},stdio:['pipe','pipe','inherit']
});
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
let id=0;
async function rpc(method,params) {
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
  const msg=JSON.parse((await lines.next()).value);
  assert.equal(msg.id,id);
  assert(!msg.error,msg.error?.message);
  return msg.result;
}
async function tool(name,args){
  const result=await rpc('tools/call',{name,arguments:args});
  if(result.isError)throw Error(result.content[0].text);
  return JSON.parse(result.content[0].text);
}
try {
  await rpc('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'smoke',version:'1'}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  assert.equal((await rpc('tools/list')).tools.length,7);
  console.log(await tool('scan_region',box));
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
  console.log('PASS: MCP, wish, Archivox schematic, placement, verification and undo');
} finally {child.stdin.end()}
