import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {gunzipSync,inflateSync} from 'node:zlib';
import {createSingleplayer,writeSnapshotWorld} from './singleplayer.mjs';
const require=createRequire(new URL('../schematic/package.json',import.meta.url));
const {read}=await import(pathToFileURL(require.resolve('nbtify')).href);
const nbt=async raw=>(await read(raw,{endian:'big',compression:null,bedrockLevel:false})).data;
const sample={mode:'snapshot',snapshot:'test',revision:'A',snapshotVersion:'1',
  selectionName:'../../恶意文件名',dimension:'minecraft:overworld',min:[-1,-64,-1],max:[1,319,1],
  blocks:[[-1,-64,-1,'minecraft:oak_log[axis=x]'],[1,319,1,'yuushya:black_bricks']]};
async function workspace(t){
  const client=await mkdtemp(join(tmpdir(),'archivox-world-'));
  t.after(()=>rm(client,{recursive:true,force:true}));
  return client;
}
async function cell(path,x,y,z){
  const data=await readFile(join(path,'region','r.'+(x>>9)+'.'+(z>>9)+'.mca'));
  const offset=data.readUIntBE(4*((x>>4&31)+32*(z>>4&31)),3)*4096;
  assert.equal(data[offset+4],2);
  const chunk=await nbt(inflateSync(data.subarray(offset+5,offset+4+data.readUInt32BE(offset))));
  assert.equal(Number(chunk.DataVersion),3955);
  const section=chunk.sections.find(s=>Number(s.Y)===(y>>4));
  const {data:words,palette}=section.block_states;
  const n=(y&15)*256+(z&15)*16+(x&15);
  return palette[Number((words[n>>4]>>BigInt((n&15)*4))&15n)];
}
test('1.21.1 creative snapshot spans negative regions and build limits without losing mod IDs or properties',async t=>{
  const client=await workspace(t);
  const result=await writeSnapshotWorld(sample,client);
  const world=result.path;
  const {Data}=await nbt(gunzipSync(await readFile(join(world,'level.dat'))));
  assert.equal(Data.Version.Name,'1.21.1');
  assert.equal(Number(Data.DataVersion),3955);
  assert.equal(Number(Data.GameType),1);
  assert.equal((await cell(world,-1,-64,-1)).Properties.axis,'x');
  assert.equal((await cell(world,1,319,1)).Name,'yuushya:black_bricks');
  assert.equal((await cell(world,Number(Data.SpawnX),Number(Data.SpawnY)-1,Number(Data.SpawnZ))).Name,'minecraft:glass');
  assert(Number(Data.SpawnZ)>1);
  assert.deepEqual(JSON.parse(await readFile(join(world,'Archivox/selection.json'))),sample.blocks);
  assert.match(await readFile(result.guide,'utf8'),/resources.zip/);
  const other=await writeSnapshotWorld({...sample,blocks:[]},client);
  assert.notEqual(other.path,world);
  assert.equal((await readdir(join(client,'saves'))).length,2);
});
test('only current saved selections may export, never caller-provided paths or blocks',async()=>{
  const feed={get:()=>sample,operation:async()=>({items:[{id:'test',version:'2'}]})};
  const body={id:'test',revision:'A'};
  await assert.rejects(createSingleplayer(feed,body),/快照已更新/);
  await assert.rejects(createSingleplayer(feed,{...body,clientPath:'x'}),/打开/);
  await assert.rejects(createSingleplayer(feed,{...body,blocks:[]}),/打开/);
  await assert.rejects(createSingleplayer(feed,{...body,id:'different'}),/改变/);
  await assert.rejects(createSingleplayer({...feed,get:()=>({...sample,mode:'live'})},body),/改变/);
});
test('invalid coordinates, duplicates and malformed states cannot create a partial save',async t=>{
  const client=await workspace(t);
  for(const blocks of [[[0,320,0,'minecraft:stone']],[sample.blocks[0],sample.blocks[0]],[[0,0,0,'bad state']]]){
    await assert.rejects(writeSnapshotWorld({...sample,blocks},client));
  }
  assert.deepEqual(await readdir(client),[]);
});
