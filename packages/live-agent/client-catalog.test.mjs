import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {discoverClient,scanClient} from './client-catalog.mjs';

const {zipSync}=createRequire(new URL('../mod-resources/package.json',import.meta.url))('fflate');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR2QAAAAASUVORK5CYII=','base64');
const json=value=>Buffer.from(JSON.stringify(value));

test('offline client catalog resolves inherited assets, localization and invalidates only changed jars',async t=>{
  const root=await mkdtemp(join(tmpdir(),'client-catalog-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const mc=join(root,'.minecraft'),cache=join(root,'cache'),version=join(mc,'versions','Vanilla');
  const key='ab'.repeat(20);
  for(const p of ['mods','assets/indexes','assets/objects/ab','versions/Vanilla'])await mkdir(join(mc,p),{recursive:true});
  await writeFile(join(version,'Vanilla.json'),json({assets:'1'}));
  await writeFile(join(mc,'assets/indexes/1.json'),json({objects:{'minecraft/lang/zh_cn.json':{hash:key}}}));
  await writeFile(join(mc,'assets/objects/ab',key),json({'block.minecraft.stone':'石头'}));
  await writeFile(join(version,'Vanilla.jar'),zipSync({
    'version.json':json({id:'1.21.1'}),
    'assets/minecraft/blockstates/stone.json':json({variants:{'':{model:'block/stone'}}}),
    'assets/minecraft/models/block/stone.json':json({textures:{all:'block/stone'}}),
    'assets/minecraft/models/block/base.json':json({textures:{particle:'#side'}}),
    'assets/minecraft/textures/block/stone.png':png,
    'assets/minecraft/lang/en_us.json':json({'block.minecraft.stone':'Stone'})
  }));
  const mod=join(mc,'mods','demo.jar');
  const writeMod=async version=>writeFile(mod,zipSync({
    'META-INF/neoforge.mods.toml':Buffer.from('[[mods]]\nmodId="demo"\ndisplayName="Demo"\nversion="'+version+'"\ndescription="""Dual\nline"""'),
    'assets/demo/blockstates/seat.json':json({variants:{'facing=north':{model:'demo:block/seat'},'facing=south':{model:'demo:block/seat'}}}),
    'assets/demo/models/block/seat.json':json({parent:'block/base',textures:{side:'block/stone'}}),
    'assets/demo/lang/en_us.json':json({'block.demo.seat':'Seat'}),
    'assets/demo/lang/zh_cn.json':json({'block.demo.seat':'座椅'}),
    'assets/demo/blockstates/../../escape.json':json({variants:{}}),
    'assets/demo/blockstates/broken.json':Buffer.from('{'),
  }));
  await writeMod('1');
  assert.equal(await discoverClient(root),mc);
  assert.equal(await discoverClient(join(mc,'mods')),mc);
  await assert.rejects(discoverClient(join(root,'missing')));
  const first=await scanClient(root,cache);
  assert.deepEqual(first.stats,{scanned:2,reused:0,total:2});
  assert.equal(first.blocks.length,2);
  assert.equal(first.mods.find(m=>m.id==='demo').description,'Dual line');
  const stone=first.blocks.find(b=>b.id==='minecraft:stone'),seat=first.blocks.find(b=>b.id==='demo:seat');
  assert.equal(stone.name,'石头');
  assert.equal(seat.name,'座椅');
  assert.equal(seat.nameEn,'Seat');
  assert.equal(seat.model,'demo:block/seat');
  assert.deepEqual(seat.properties.facing,['north','south']);
  assert.equal(stone.texture,seat.texture);
  assert.ok(stone.texture.startsWith(cache));
  assert.deepEqual(await readFile(stone.texture),png);
  const second=await scanClient(mc,cache);
  assert.equal(second.stats.reused,2);
  assert.equal(second.fingerprint,first.fingerprint);
  assert.deepEqual(second.blocks,first.blocks);
  await writeMod('2.0.8');
  const third=await scanClient(mc,cache);
  assert.deepEqual(third.stats,{scanned:1,reused:1,total:2});
  assert.notEqual(third.fingerprint,first.fingerprint);
  assert.equal(third.mods.find(m=>m.id==='demo').version,'2.0.8');
  await writeFile(join(mc,'mods','bad.jar'),'invalid');
  const broken=await scanClient(mc,cache);
  assert.equal(broken.issues.length,1);
  assert.deepEqual(broken.blocks,first.blocks);
});
