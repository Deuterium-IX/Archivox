// Windows demo for a separate, already-installed flat NeoForge server.
import {createInterface} from 'node:readline';
import {createAgent,request} from './live.mjs';
import {startFixture} from './fixture-server.mjs';

const mcp=process.argv.includes('--mcp');
const {server,send,ready,close}=await startFixture('demo',{
  directory:process.argv.slice(2).find(arg=>!arg.startsWith('--')),mcp
});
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
try {
  let loaded=false;
  await ready(async()=>{
    if(!loaded){
      await request('scan',box).catch(e=>{if(!e.message.includes('Chunk not loaded'))throw e});
      send('forceload add 0 0 31 31');
      loaded=true;
    }
    await request('scan',box);
  },120);
  if(mcp) {
    await import('./mcp.mjs');
  } else if(process.argv.includes('--smoke')) {
    send('gamerule randomTickSpeed 0');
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
} finally {await close()}
