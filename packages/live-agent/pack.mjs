// Windows, an isolated local NeoForge 21.1.248 server, never the original client directory.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join,resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { request } from './live.mjs';
import { createWorker,serve } from './wishes.mjs';

const cwd=resolve(process.argv[2]||'../dx-server');
const urban=process.argv.includes('--urban');
const visual=process.argv.includes("--visual");
const trials=visual||process.argv.includes("--trials");
const smoke=trials||urban||process.argv.includes('--smoke');
const props=await readFile(join(cwd,'server.properties'),'utf8');
assert(/^server-ip=127\.0\.0\.1\r?$/m.test(props) && /^level-type=minecraft\\?:flat\r?$/m.test(props),'Requires loopback superflat test server');
process.env.ARCHIVOX_TOKEN=randomBytes(32).toString('hex');
process.env.ARCHIVOX_PORT='18769';
const java=process.env.JAVA_HOME?join(process.env.JAVA_HOME,'bin/java.exe'):'java';
const args=['-Xms2G','-Xmx8G','-Dfile.encoding=UTF-8','-Dstdout.encoding=UTF-8','-Dstderr.encoding=UTF-8','-Duser.language=en','-Djava.awt.headless=true'];
if(smoke)args.push('-Djdk.net.hosts.file=local.hosts');
args.push('@libraries/net/neoforged/neoforge/21.1.248/win_args.txt','nogui');
if(smoke)args.push('--world',(trials?'ax-trials-':'ax-smoke-')+Date.now());
const env=Object.fromEntries(['SystemRoot','Path','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ARCHIVOX_PORT','ARCHIVOX_TOKEN'].map(k=>[k,process.env[k]]));
const server=spawn(java,args,{cwd,env,stdio:['pipe','inherit','inherit']});
const end=once(server,'exit');
const stop=new AbortController();
server.once('exit',()=>stop.abort());
server.stdin.on('error',()=>{});
function send(line){ server.stdin.write(line+'\n') }
process.on('SIGINT',()=>{stop.abort();send('stop')});
const box={dimension:'minecraft:overworld',min:[0,-61,0],max:[31,-25,31]};
async function check(){
  const before=await request('scan',box);
  assert.equal(before.blocks.length,1024,'Use an empty, isolated flat plot');
  const worker=createWorker();
  async function command(line,action){
    if(line)send('wish '+line);
    for(let i=0;i<80;i++){
      await wait(250);
      const task=await request('poll',{});
      if(!task.job)continue;
      assert.equal(task.player,'console');
      assert.equal(task.action,action);
      if(action==='plan')assert.equal(task.wish,line.replace(/^terrain auto /,''));
      const result=await worker(task);
      console.log('WISH_RESULT',JSON.stringify(result));
      return result;
    }
    throw Error('Command did not dispatch: '+action);
  }
  if(trials){
    send('fill 0 -61 0 31 -58 31 minecraft:dirt');
    send('fill 0 -57 0 31 -57 31 minecraft:grass_block');
    if(visual){
      send('fill 0 -57 0 1 -57 31 minecraft:water');
      for(const [x,z] of [[4,4],[27,5],[26,27]]){
        send('fill '+x+' -56 '+z+' '+x+' -53 '+z+' minecraft:birch_log');
        send('fill '+(x-2)+' -52 '+(z-2)+' '+(x+2)+' -50 '+(z+2)+' minecraft:birch_leaves[persistent=true]');
      }
    }
    await wait(1200);
    const full={...box,min:[0,-64,0]};
    const baseline=(await request('scan',full)).blocks;
    if(visual){
      assert(baseline.some(b=>b[3].startsWith('minecraft:water')));
      assert(baseline.some(b=>b[3].startsWith('minecraft:birch_leaves')));
    }
    const p=await command(visual?
      'terrain auto 在中心抬高两格形成半径约11格的圆形草坡，坡顶建一座有玻璃观景窗、分层屋檐和暖光的日式山居茶室，宽深9格，留北门，使用raise和ops。':
      'terrain auto 在选区中心削低两格做圆形下沉花园，半径约11格，中心留平地。建一座有屋顶和窗的中式茶室，宽深7到9格。三案均用 lower 和 ops，初稿四壁封闭让模拟器自动开北门。','plan');
    if(visual){
      assert.equal(p.rounds,2);
      const saved=JSON.parse(await readFile(p.reportPath.replace(/\.html$/,'.json'),'utf8'));
      assert.equal(saved.details[0].score,p.score);
      assert.equal(saved.details.length,p.trials.length);
      for(const version of saved.details){
        assert.equal(version.history.length,3-version.visual.round);
        const png=await readFile(p.reportPath.replace(/\.trials\.html$/,'.'+version.visual.id+'.png'));
        assert.equal(png.toString('ascii',1,4),'PNG');
      }
      assert(p.trials.every(t=>t.visual.comment&&t.visual.suggestion));
      for(const round of [0,1,2])assert(p.trials.some(t=>t.visual.round===round));
    }
    assert((visual?p.land.raised:p.land.cut)>0 && p.type!=='sculpt');
    assert(p.trials.length>=2 && p.trials.every(t=>t.native.verified&&t.native.undone&&t.score<=p.score));
    assert.deepEqual((await request('scan',full)).blocks,baseline);
    const built=await command(null,'build');
    try {
      assert.equal(built.id,p.id);
      assert.equal(built.count,p.count);
      assert(built.verified);
    } finally {assert.equal((await command('undo','undo')).count,p.count)}
    assert.deepEqual((await request('scan',full)).blocks,baseline);
    console.log('PASS: trials, unchanged baseline, auto construction, full readback, undo');
    return;
  }
  if(urban){
    const verify=async (wish,type)=>{
      const original=await request('scan',box);
      const p=await command(wish,'plan');
      assert.equal(p.type,type);
      assert.deepEqual((await request('scan',box)).blocks,original.blocks);
      const r=await command('build','build');
      try {
        assert(r.verified);
        assert.equal(r.id,p.id);
        assert.equal((await request('scan',box)).blocks.length,original.blocks.length+p.count);
      } finally {assert.equal((await command('undo','undo')).count,p.count)}
      assert.deepEqual((await request('scan',box)).blocks,original.blocks);
    };
    await verify('建一个四栋建筑的日式街区，包含两栋小民居、茶馆和书屋。每栋宽深不超过9，北侧居中留门，用石砖路连接，沿路每隔5格盖印一盏路灯。','district');
    send('fill 10 -61 0 21 -61 31 minecraft:water');
    await wait(1400);
    await verify('在河道上自动选址，从西岸到东岸建一座宽五格有灯光和栏杆的中式桥。','bridge');
    console.log('PASS: district, street stamps, river crossing, preview, readback and undo');
    return;
  }
  const preview=await command('建一座中世纪城堡','plan');
  assert.deepEqual((await request('scan',box)).blocks,before.blocks);
  const built=await command('build','build');
  try {
    assert.equal(built.id,preview.id);
    assert.equal(built.verified,true);
    assert.equal(built.count,preview.count);
    assert.equal((await request('scan',box)).blocks.length,1024+built.count);
  } finally {
    assert.equal((await command('undo','undo')).count,built.count);
  }
  assert.deepEqual((await request('scan',box)).blocks,before.blocks);
  console.log('PASS: Deuterium IX wish → Codex → preview → build → verify → undo');
}

try {
  let ready=false;
  for(let i=0;i<300&&!stop.signal.aborted;i++){
    try {
      await request('scan',{...box,max:box.min});
      ready=true;
      break;
    }
    catch(e) {if(e.message.includes('Chunk not loaded')){ready=true;break}await wait(1000)}
  }
  if(!ready)throw Error('Bridge failed to start within 300s');
  send('forceload add 0 0 31 31');
  if(smoke)send('gamerule randomTickSpeed 0');
  await wait(1800);
  if(smoke)await check();
  else {
    if(process.argv.includes('--web')){
      const {startStudio}=await import('../../studio-web/server.mjs');
      const web=await startStudio({port:18780});
      console.log('实时工作台 http://127.0.0.1:18780/');
      server.once('exit',()=>web.close());
    }
    console.log('就绪。输入 wish 空格加愿望，确认用 wish build，撤销用 wish undo，关服用 stop。');
    const input=createInterface({input:process.stdin});
    input.on('line',line=>send(line.replace(/^\//,'')));
    server.once('exit',()=>{input.close();process.stdin.unref?.()});
    await serve({signal:stop.signal,onResult:r=>console.log('WISH_RESULT',JSON.stringify(r))});
  }
} finally {
  if(!stop.signal.aborted)send('stop');
  await end;
}
