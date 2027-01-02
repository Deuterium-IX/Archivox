import test from 'node:test';
import assert from 'node:assert/strict';
import {combine,policyGuard} from './materials.mjs';
import {compileDesign,withMaterials} from './geometry.mjs';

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
