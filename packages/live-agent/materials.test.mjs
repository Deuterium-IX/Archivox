import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Resvg} from '@resvg/resvg-js';
import {decodeTexture} from '../mod-resources/src/png-tones.ts';
import {queryCatalog,materialSheet,combine,designGuide,measureTexture,policyGuard} from './materials.mjs';
import {compileDesign,withMaterials} from './geometry.mjs';

import {detailState} from './block-states.mjs';

const id='cluttered:willow_planks';
const policy={disabledMods:[],disabledBlocks:[],supported:[id,'minecraft:granite','minecraft:stone','framedblocks:framed_panel']};
const scan={blocks:[{id,name:'Willow planks'},{id:'cluttered:removed',name:'old'}],mods:[{id:'cluttered',name:'Cluttered'}]};
const runtime={mods:[],blocks:[{id,name:'柳木木板',tabs:['装饰','建筑方块'],properties:{},solid:true},
  {id:'demo:machine',name:'工作机',blockEntity:true,tabs:[]}]};
test('runtime registry names and creative tabs override assets, supported is independent of enablement',()=>{
  const result=combine(scan,runtime,{...policy,disabledMods:['cluttered']});
  assert.equal(result.blocks.length,2);
  const [wood,machine]=result.blocks;
  assert.equal(wood.name,'柳木木板');
  assert.deepEqual(wood.tabs,['装饰','建筑方块']);
  assert.equal(wood.supported,true);
  assert.equal(wood.allowed,true);
  assert.equal(result.enabled(wood),false);
  assert.equal(machine.supported,false);
  assert.match(machine.reason,/实体/);
  assert.equal(combine(scan,null,policy).blocks[0].name,'Willow planks');
});
test('server capability, mod, block and camouflage restrictions apply independently to destinations',()=>{
  const guard=policyGuard({...policy,disabledBlocks:['minecraft:stone'],disabledMods:['cluttered']});
  const check=to=>guard([[0,1,2,'minecraft:stone',to]]);
  check('minecraft:air');
  check('minecraft:granite');
  for(const name of [id,'minecraft:stone','framedblocks:framed_panel[camo=stone,facing=east]'])
    assert.throws(()=>check(name),/已禁用/);
  assert.throws(()=>check('demo:machine'),/不支持/);
});
test('newly authorized cubes are scoped to the current design only',async()=>{
  const build=()=>compileDesign({ops:[['box',id,0,0,0,0,0,0]]});
  await Promise.all([
    withMaterials(policy,async()=>{await Promise.resolve();assert.equal(build().blocks[0][3],id)}),
    withMaterials({...policy,disabledBlocks:[id]},async()=>{await Promise.resolve();assert.throws(build,/不支持/)})
  ]);
  assert.throws(build,/不支持/);
});
test('workstation orientation mirrors with the room and retains its mounting face',()=>{
  assert.equal(detailState('minecraft:loom[facing=east]',-1,1),'minecraft:loom[facing=west]');
  assert.equal(detailState('stonecutter[facing=south]',1,-1),'minecraft:stonecutter[facing=north]');
  assert.equal(detailState('grindstone[facing=north,face=floor]',1,-1),'minecraft:grindstone[face=floor,facing=south]');
  assert.equal(detailState('loom[face=wall]'),undefined);
});
test('material guide distinguishes utility, decoration and frame geometry',()=>{
  const supported=['minecraft:loom','cluttered:willow_bookshelf_vase','framedblocks:framed_panel','framedblocks:framed_slope'];
  const {blocks}=combine({mods:[],blocks:supported.map(id=>({id}))},null,{...policy,supported});
  for(const [i,pattern] of [/可交互/,/不作容器/,/薄墙/,/坡顶/].entries())assert.match(blocks[i].usage,pattern);
});
test('a frame requires an available cover and never recommends disabled covers',()=>{
  const frame='framedblocks:framed_panel';
  const assets={mods:[],blocks:[{id:frame}]};
  const supported=[frame,'minecraft:oak_planks','minecraft:spruce_planks'];
  const sample=disabledBlocks=>{
    const index=combine(assets,null,{...policy,supported,disabledBlocks});
    return index.detail(index.blocks[0]);
  };
  assert.deepEqual(sample(['minecraft:oak_planks']).properties.camo,['spruce_planks']);
  assert.equal(sample(supported.slice(1)).enabled,false);
});
test('representative texture evidence distinguishes holes from translucent texels',()=>{
  // RGBA strip with one clear, one partially transparent and one opaque pixel.
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAABCAYAAAAb4BS0AAAAFUlEQVR4nGP4z8DAwPCfoYGB4f9/ABh3BH0o7sXqAAAAAElFTkSuQmCC','base64');
  assert.deepEqual(measureTexture(png),{width:3,height:1,clearPixels:1,translucentPixels:1});
  assert.equal(measureTexture(png.subarray(0,15)),undefined);
});
test('guide ranks by function, not colour or a misleading namespace',async()=>{
  const supported=['minecraft:tinted_glass','minecraft:glass','minecraft:oak_log','minecraft:stone',
    'minecraft:glass_pane','minecraft:glowstone','minecraft:lantern','minecraft:spruce_log',
    'framedblocks:framed_panel','framedblocks:framed_slope','minecraft:oak_planks',
    'farmersdelight:carrot_crate','yuushya:oak_framed_planks','mcwroofs:white_roof_block'];
  const assets={mods:[],blocks:supported.map(id=>({id}))};
  const guide=await designGuide(assets,null,{...policy,supported},'天窗采光和屋檐');
  const from=mod=>guide.palette.find(m=>m.mod===mod).samples;
  assert.equal(from('framedblocks')[0].id,'framedblocks:framed_slope');
  assert.equal(from('minecraft')[0].id,'minecraft:glass');
  assert.equal(from('minecraft').some(b=>b.id==='minecraft:tinted_glass'),false);
  assert.match(from('farmersdelight')[0].usage,/食材/);
  assert.notEqual(from('farmersdelight')[0].category,'照明与装饰');
  assert.match(from('yuushya')[0].usage,/整格/);
  assert.match(from('mcwroofs')[0].usage,/整格/);
});
test('registry facts do not imply writable properties, light transmission or full collision',async()=>{
  const slope='framedblocks:framed_slope',window='cluttered:wooden_window_divided',cover='minecraft:oak_planks';
  const catalog={mods:[],blocks:[{id:slope,model:'framedblocks:block/framed_cube'},{id:window,model:'cluttered:block/wooden_window_divided'}]};
  const profile={mods:[],blocks:[
    {id:window,kind:'CustomGlassBlock',solid:true,light:0,render:'MODEL'},
    {id:slope,defaults:{type:'bottom',facing:'north',solid:'false'}},{id:cover}
  ]};
  const settings={...policy,supported:[window,slope,cover]};
  const result=combine(catalog,profile,settings);
  const frame=result.detail(result.blocks.find(b=>b.id===slope));
  assert.deepEqual(frame.defaults,{facing:'north'});
  assert.deepEqual(frame.properties.half,['bottom','top']);
  assert.deepEqual(frame.properties.camo,['oak_planks']);
  const guide=await designGuide(catalog,profile,settings,'窗');
  const samples=guide.palette.flatMap(m=>m.samples);
  const pane=samples.find(b=>b.id===window);
  assert.equal(pane.kind,'CustomGlassBlock');
  assert.equal(pane.light,0);
  assert.equal(pane.solid,true);
  assert.match(pane.usage,/不能通行/);
  assert.equal(samples.find(b=>b.id===slope).model,undefined);
  assert.match(guide.evidence,/碰撞/);
});
test('curved eaves suggest paired tiles and half slopes within the player policy',async()=>{
  const tiles=['yuushya:gray_tile_lower','yuushya:gray_tile_upper'];
  const ramps=['framedblocks:framed_slope_slab','framedblocks:framed_elevated_slope_slab'];
  const supported=['minecraft:oak_planks','yuushya:gray_tile','framedblocks:framed_panel','framedblocks:framed_slope',...tiles,...ramps];
  const assets={mods:[],blocks:supported.map(id=>({id}))};
  const guide=await designGuide(assets,null,{...policy,supported},'圆润的唐破风屋顶');
  const from=mod=>guide.palette.find(m=>m.mod===mod).samples;
  for(const id of tiles)assert.ok(from('yuushya').slice(0,2).some(b=>b.id===id&&b.properties.pos.includes('right')));
  for(const id of ramps)assert.ok(from('framedblocks').some(b=>b.id===id&&b.usage.includes('半坡')));
});

test('coverage, pagination and exact comparisons keep unavailable materials out of the default palette',async()=>{
  const ids=Array.from({length:70},(_,i)=>'demo:b'+i);
  const assets={scan:{mods:[],blocks:ids.map(id=>({id}))}};
  const settings={...policy,supported:ids.slice(0,66),disabledBlocks:[ids[0]]};
  const page=args=>queryCatalog(assets,settings,args);
  const first=await page({mod:'demo',limit:50});
  assert.deepEqual(first.coverage,{client:70,supported:66,enabled:65});
  assert.equal(first.nextOffset,50);
  const last=await page({offset:first.nextOffset,limit:50});
  assert.equal(last.nextOffset,null);
  assert.deepEqual([...first.blocks,...last.blocks].map(x=>x.id),ids.slice(1,66));
  const desired=[ids[66],ids[0],ids[8]];
  const all=await page({ids:desired,includeDisabled:true});
  assert.deepEqual(all.blocks.map(x=>x.id),desired);
  assert.match(all.blocks[0].reason,/服务器/);
  assert.match(all.blocks[1].reason,/玩家/);
  assert.equal(all.blocks[2].enabled,true);
  assert.equal((await page({offset:500})).blocks.length,0);
});
test('the brief can prioritize unpatterned red walls over unrelated blocks',async()=>{
  const supported=['minecraft:stone','minecraft:oak_planks','minecraft:white_concrete','minecraft:red_concrete'];
  const guide=await designGuide({mods:[],blocks:supported.map(id=>({id}))},null,{...policy,supported},'整洁的红墙');
  assert.equal(guide.palette[0].samples[0].id,'minecraft:red_concrete');
});
test('the tiled contact sheet has real pixels, explicitly mapped cells and no bare frames',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'archivox-swatch-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'tile.png');
  const png=new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="8" height="16" fill="black"/><rect x="8" width="8" height="16" fill="white"/></svg>').render().asPng();
  await writeFile(path,png);
  const texture=measureTexture(png);
  assert.equal(texture.lumaStdDev,127.5);
  const blocks=[{mod:'framedblocks',texture,icon:'a'},{mod:'demo',texture,icon:'a'},{icon:'unknown'}];
  const image=await materialSheet(blocks,new Map([['a',path]]));
  const {pixels,width}=decodeTexture(image,()=>true);
  assert.equal(width,200);
  for(const x of [14,78,142])assert.equal(pixels[(24*width+x)*4],0);
  assert.equal(pixels[(24*width+52)*4],255);
  assert.deepEqual(blocks.map(b=>b.swatch),[undefined,{row:1,column:1},undefined]);
});
