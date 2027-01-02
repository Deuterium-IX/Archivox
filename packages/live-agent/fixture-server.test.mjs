import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {checkFixture,startFixture} from './fixture-server.mjs';

const flat='server-ip=127.0.0.1\r\nlevel-type=minecraft\\:flat\r\n';
const camera=flat+'server-port=25590\nmax-players=1\ngamemode=spectator\nonline-mode=false\n';
test('fixture launchers require loopback, expected terrain and unambiguous settings',()=>{
  checkFixture('studio',camera);
  checkFixture('alpine',camera.replace('flat','normal'));
  for(const name of ['demo','pack']){
    checkFixture(name,flat.replace('\\:',':'));
    for(const suffix of ['server-ip','server-ip=0.0.0.0','  server-ip : 0.0.0.0','level-type=minecraft:normal'])
      assert.throws(()=>checkFixture(name,flat+suffix),/isolated/);
  }
  assert.throws(()=>checkFixture('studio',flat),/server-port/);
  assert.throws(()=>checkFixture('studio',camera.replace('max-players=1','max-players=5')),/max-players/);
  assert.throws(()=>checkFixture('alpine',camera),/level-type/);
});

test('a failed probe cannot report readiness, and repeated shutdown sends stop once',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'archivox-fixture-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  await writeFile(join(directory,'server.properties'),flat);
  const log=[],server=new EventEmitter();
  server.stdin=Object.assign(new EventEmitter(),{
    write:line=>log.push(line),
    end(line){log.push(line);queueMicrotask(()=>server.emit('exit',0))}
  });
  const prior=process.listenerCount('SIGINT');
  const f=await startFixture('demo',{directory,mcp:true},(java,args,{env,stdio,cwd})=>{
    assert.equal(cwd,directory);
    assert.equal(stdio[1],2);
    assert.equal(env.ARCHIVOX_PORT,'18767');
    assert.equal(env.ARCHIVOX_TOKEN.length,64);
    queueMicrotask(()=>server.emit('spawn'));
    return server;
  });
  await assert.rejects(f.ready(()=>{},0),/unavailable/);
  await f.ready(()=>{},1);
  f.send('save-all');
  await Promise.all([f.close(),f.close()]);
  f.send('ignored');
  assert.deepEqual(log,['save-all\n','stop\n']);
  assert.equal(process.listenerCount('SIGINT'),prior);
  assert.ok(f.signal.aborted);
});
