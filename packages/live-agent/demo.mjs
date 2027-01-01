// Windows demo for a separate, already-installed flat NeoForge server.
import {spawn} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createAgent,request} from './live.mjs';

const cwd = resolve(process.argv[2] || '../ax-server');
const props = await readFile(join(cwd,'server.properties'),'utf8');
if (!/^server-ip=127\.0\.0\.1\r?$/m.test(props) || !/^level-type=minecraft\\?:flat\r?$/m.test(props))
  throw Error('Use only a local disposable superflat test server');
process.env.ARCHIVOX_PORT='18767';
process.env.ARCHIVOX_TOKEN=randomBytes(32).toString('hex');
const java=process.env.JAVA_HOME ? join(process.env.JAVA_HOME,'bin','java.exe') : 'java';
const mcp = process.argv.includes('--mcp');
const server=spawn(java,['-Xmx3G','@libraries/net/neoforged/neoforge/21.1.248/win_args.txt','nogui'],
  {cwd,stdio:['pipe',mcp?2:'inherit','inherit']});
const ended=once(server,'exit');
const box={dimension:'minecraft:overworld',min:[0,-61,0],max:[31,-40,31]};
const agent=createAgent();
const history=[];
let pending;
async function run(line) {
  const input=line.trim();
  if (!input) return;
  if (input==='撤销' || input.startsWith('撤销 ')) {
    const id=input.split(/\s+/)[1] || history.at(-1);
    if (!id) throw Error('请提供施工回执 ID');
    console.log(await agent('undo_build',{id}));
    if (id===history.at(-1)) history.pop();
    pending=null;
  } else if (input==='施工') {
    if (!pending) throw Error('请先输入愿望');
    await agent('validate_build',{id:pending.id});
    const result=await agent('execute_build',{id:pending.id});
    history.push(result.id);
    pending=null;
    console.log('施工回执',result);
  } else {
    pending=null;
    const design=input.endsWith('.schem') ? {schematic:input} : {wish:input};
    const preview=await agent('generate_plan',{...box,...design});
    await agent('validate_build',{id:preview.id});
    pending=preview;
    console.log('方案',preview);
    console.log('输入「施工」确认，或输入新愿望重新规划。');
  }
}
process.on('SIGINT',()=>{process.stdin.destroy();server.stdin.end('stop\n')});
server.stdin.on('error',()=>{});
try {
  let loaded=false;
  for(let i=0;i<120;i++) {
    if(server.exitCode!==null) throw Error('Server exited');
    try {
      if (!loaded) {
        await request('scan',box).catch(e=>{if(!e.message.includes('Chunk not loaded'))throw e});
        server.stdin.write('forceload add 0 0 31 31\n');
        loaded=true;
      }
      await request('scan',box);
      break;
    } catch(e) {
      if(i===119) throw e;
      await new Promise(r=>setTimeout(r,1000));
    }
  }
  if(mcp) {
    await import('./mcp.mjs');
  } else if(process.argv.includes('--smoke')) {
    server.stdin.write('gamerule randomTickSpeed 0\n');
    await import('./smoke.mjs');
  } else {
    console.log('测试区 X/Z 0–31，地面 Y=-61。输入愿望，例如「建一座中世纪城堡」，也可以输入「施工」「撤销」「退出」。');
    const lines=createInterface({input:process.stdin});
    server.once('exit',()=>lines.close());
    for await(const line of lines){
      if(line.trim()==='退出')break;
      try {await run(line)} catch(e){console.error(e.message)}
    }
    lines.close();
    process.stdin.unref?.();
  }
} finally {
  if(server.exitCode===null && !server.stdin.writableEnded) server.stdin.end('stop\n');
  await ended;
}
