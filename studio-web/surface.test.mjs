import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {scanClient} from '../packages/live-agent/client-catalog.mjs';
import {buildSurface,addModelFacts} from '../packages/live-agent/client-models.mjs';

const {zipSync}=createRequire(new URL('../packages/mod-resources/package.json',import.meta.url))('fflate');
const json=value=>Buffer.from(JSON.stringify(value));
const state=model=>json({variants:{'':{model}}});
// Synthetic 64x32 sprite sheet and 16x16 tile. The wide sheet must survive byte for byte.
const sheet=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAAAgCAYAAACinX6EAAAAXElEQVR4nO3QMREAIBDAsB/QhHwEoAoZGeiQvde5e52fjQ7QGqADtAboAK0BOkBrgA7QGqADtAboAK0BOkBrgA7QGqADtAboAK0BOkBrgA7QGqADtAboAK0BOkB7tSEQ0wfjn6cAAAAASUVORK5CYII=','base64');
const tile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGM4ZcayjxLMMGrAqAGjBgwXAwB0nsIQaFsAnwAAAABJRU5ErkJggg==','base64');
const id='demo:bracket',north=id+'[facing=north]',east=id+'[facing=east]';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'ax-surface-')),dir=join(root,'mods');
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(dir);
  await writeFile(join(dir,'base.jar'),zipSync({
    'assets/minecraft/blockstates/oak_planks.json':state('block/oak_planks'),
    'assets/minecraft/models/block/oak_planks.json':json({parent:'block/cube_all',textures:{all:'block/oak'}}),
    'assets/minecraft/textures/block/oak.png':tile,
    'assets/base/models/block/bracket.json':json({
      textures:{end:'#sheet'},elements:[{from:[2,4,1],to:[14,12,5],faces:{
        north:{texture:'#end',uv:[2,4,14,12],rotation:90,tintindex:0},
        up:{texture:'minecraft:block/oak'}
      }}]
    })
  }));
  await writeFile(join(dir,'demo.jar'),zipSync({
    'assets/demo/blockstates/bracket.json':json({variants:{
      'facing=north':{model:'demo:block/bracket'},'facing=east':{model:'demo:block/bracket',y:90}
    }}),
    'assets/demo/models/block/bracket.json':json({parent:'base:block/bracket',textures:{sheet:'demo:block/sheet'}}),
    'assets/demo/textures/block/sheet.png':sheet,
    'assets/demo/blockstates/dynamic.json':state('demo:block/dynamic'),
    'assets/demo/models/block/dynamic.json':json({loader:'demo:dynamic',textures:{particle:'block/oak'}}),
    'assets/demo/blockstates/missing.json':state('demo:block/missing'),
    'assets/demo/models/block/missing.json':json({parent:'block/cube_all',textures:{all:'demo:block/missing'}})
  }));
  const scan=await scanClient(root,join(root,'cache'));
  assert.deepEqual(scan.issues,[]);
  return {root,scan,runtime:{blocks:[{id,defaults:{facing:'north'},light:9}]}};
}

test('cross-JAR parents, rectangular sheets, face UVs and facing variants reach the Web model and agent',async t=>{
  const client=await fixture(t);
  const {models,textures}=await buildSurface([id,north,east],client);
  assert.deepEqual(models[id],models[north]);
  assert.equal(models[id].light,9);
  assert.equal(models[east].complete,true);
  assert.equal(textures.length,2);
  const front=model=>model.faces.find(f=>f.tint);
  const original=front(models[north]),rotated=front(models[east]);
  assert.deepEqual(Buffer.from(textures[original.texture],'base64'),sheet);
  assert.deepEqual(original.uv,[[14/16,4/16],[2/16,4/16],[2/16,12/16],[14/16,12/16]]);
  assert.deepEqual(rotated.uv,original.uv);
  assert.deepEqual(rotated.positions,original.positions.map(([x,y,z])=>[1-z,y,x]));
  assert.ok(original.positions.every(p=>p[2]===1/16));
  const rows=[{id}];
  await addModelFacts(rows,client);
  assert.deepEqual(rows[0].renderBounds,{min:[2,4,1],max:[14,12,5],faces:2,sprites:2});
});

test('FramedBlocks inclines and half-width panels retain camouflage and directional geometry',async t=>{
  const client=await fixture(t);
  const slopes=['bottom','top'].map(h=>'framedblocks:framed_slope[camo=oak_planks,facing=east,half='+h+']');
  const panel='framedblocks:framed_panel[camo=oak_planks,facing=north]';
  const {models,textures}=await buildSurface([...slopes,panel],client);
  assert.deepEqual(textures,[tile.toString('base64')]);
  for(const [cap,key] of slopes.entries()){
    const {faces}=models[key];
    assert.equal(faces.length,5);
    assert.equal(faces.filter(f=>f.positions.length===3).length,2);
    assert.ok(faces.every(f=>f.texture===0&&f.positions.every(([x,y])=>x===1||y===cap)));
    const incline=faces.find(f=>f.positions.length===4&&f.positions.every(([x,y])=>y===(cap?1-x:x)));
    assert.ok(incline);
    assert.deepEqual(new Set(incline.uv.map(p=>p.join())),new Set(['0,0','1,0','1,1','0,1']));
  }
  assert.equal(models[panel].faces.length,6);
  const depth=new Set(models[panel].faces.flatMap(f=>f.positions.map(p=>p[2])));
  assert.deepEqual(depth,new Set([0,.5]));
});

test('particle-only and missing resources do not invent authored geometry or poison adjacent models',async t=>{
  const client=await fixture(t);
  const ids=['demo:dynamic','demo:missing','demo:absent','framedblocks:framed_panel'];
  const {models,textures}=await buildSurface([...ids,id],client);
  assert.equal(models['demo:dynamic'].complete,false);
  assert.equal(models['demo:dynamic'].faces.length,6);
  assert.ok(models['demo:dynamic'].faces.every(f=>textures[f.texture]===tile.toString('base64')));
  for(const key of ids.slice(1))assert.equal(models[key],undefined);
  assert.equal(models[id].complete,true);
  const rows=ids.map(id=>({id}));
  await addModelFacts(rows,client);
  assert.ok(rows.every(row=>!row.renderBounds));
});

test('loopback surfaces require the current revision both before and after resolution and report exact byte lengths',async t=>{
  const {root}=await fixture(t);
  // Redirect both autodetection and local settings before server.mjs imports the client catalog.
  for(const [name,path] of Object.entries({CODEX_HOME:join(root,'home'),ARCHIVOX_CLIENT:root})){
    const was=process.env[name];
    process.env[name]=path;
    t.after(()=>{if(was===undefined)delete process.env[name];else process.env[name]=was});
  }
  const {startStudio}=await import('./server.mjs');
  const data={revision:'current',selectionName:'山樱社',blocks:[[0,2,0,north],[1,2,0,north]]};
  let reads=0,changed=false;
  const feed={
    start(){},close(){},operation(){throw Error('unexpected command')},
    get(key){
      assert.equal(key,'source');
      reads++;
      return changed&&reads>1?{...data,revision:'new'}:data;
    }
  };
  const port=19787,origin='http://127.0.0.1:'+port;
  const server=await startStudio({port,mapOnly:true,feed});
  t.after(()=>server.close());
  const url=origin+'/surface?revision=current';
  assert.equal((await fetch(url,{headers:{origin:'https://example.org'}})).status,403);
  assert.equal(reads,0);
  for(const query of ['','?revision=old'])assert.equal((await fetch(origin+'/surface'+query)).status,409);
  async function read(url){
    const response=await fetch(url,{headers:{origin}});
    assert.equal(response.status,200);
    const bytes=await response.bytes();
    assert.equal(response.headers.get('content-length'),String(bytes.length));
    return JSON.parse(new TextDecoder().decode(bytes));
  }
  assert.deepEqual(await read(origin+'/source/site.json'),data);
  const result=await read(url);
  assert.deepEqual(Object.keys(result.models),[north]);
  assert.equal(result.models[north].complete,true);
  assert.ok(result.textures.includes(sheet.toString('base64')));
  assert.doesNotMatch(JSON.stringify(result),/\.jar|ax-surface-/);
  changed=true;reads=0;
  assert.equal((await fetch(url)).status,409);
});

test('half slopes meet at the same height and upward trim grows from the floor',async t=>{
  const client=await fixture(t);
  const first='framedblocks:framed_slope_slab[camo=oak_planks,facing=east,half=bottom,top_half=false]';
  const next='framedblocks:framed_elevated_slope_slab[camo=oak_planks,facing=east,half=bottom]';
  const trim='framedblocks:framed_layered_cube[camo=oak_planks,facing=up,layers=3]';
  const {models}=await buildSurface([first,next,trim],client);
  const heights=(id,x)=>new Set(models[id].faces.flatMap(f=>f.positions.filter(p=>p[0]===x).map(p=>p[1])));
  assert.deepEqual(heights(first,0),new Set([0]));
  assert.deepEqual(heights(first,1),new Set([0,.5]));
  assert.deepEqual(heights(next,0),heights(first,1));
  assert.deepEqual(heights(next,1),new Set([0,1]));
  assert.deepEqual(heights(trim,0),new Set([0,3/8]));
});
