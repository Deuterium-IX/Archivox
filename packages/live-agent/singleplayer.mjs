import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {lstat,mkdir} from 'node:fs/promises';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {createDirectorySink} from '../world-save/src/node.ts';
import {Region} from '../world-save/src/region.ts';
import {levelDat} from '../world-save/src/levelDat.ts';
import {encodeChunk} from '../world-save/src/chunk.ts';
import {encodeSection} from '../world-save/src/section.ts';
import {compoundList} from '../schematic/src/exchange-common.ts';
import {currentGameDirectory} from './materials.mjs';

const FORMAT={name:'1.21.1',dataVersion:3955};
const AIR='minecraft:air';
const empty=Array.from({length:24},(_,i)=>encodeSection(i,Array(4096).fill(AIR)));
const terrain={layers:[{block:AIR,height:1}]};
const text=s=>Buffer.from(s,'utf8');
const vector=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isSafeInteger);
const validState=/^[a-z0-9_.-]+:[a-z0-9_./-]+(?:\[[a-z0-9_]+=[a-z0-9_.-]+(?:,[a-z0-9_]+=[a-z0-9_.-]+)*\])?$/;
const inside=(p,min,max)=>min.every((v,i)=>v<=p[i]&&p[i]<=max[i]);
const volume=(min,max)=>min.reduce((v,n,i)=>v*(max[i]-n+1),1);

function validate({min,max,blocks}){
  if(!vector(min)||!vector(max)||!inside(min,min,max)||min[1]<-64||max[1]>319||
      [min[0],min[2],max[0],max[2]].some(v=>Math.abs(v)>29999983)||
      volume(min,max)>2097152||((max[0]>>4)-(min[0]>>4)+1)*((max[2]>>4)-(min[2]>>4)+1)>128||
      !Array.isArray(blocks)||blocks.length>volume(min,max))throw Error('选区超出单人主世界的高度、边界或体积限制');
}

// Keep the source coordinates untouched, even for an entirely empty selection.
function landing(min,max){
  const x=Math.floor((min[0]+max[0])/2), distance=Math.min(64,Math.max(9,Math.ceil((max[0]-min[0]+1)*.8)));
  const south=max[2]+distance<29999980;
  return {x:Math.max(-29999981,Math.min(29999981,x)),z:south?max[2]+distance:min[2]-distance,
    y:Math.min(317,Math.max(-61,Math.floor((min[1]+max[1])/2)+2)),yaw:south?180:0};
}

export async function writeSnapshotWorld(data,client){
  validate(data);
  const {min,max,blocks}=data;
  const spawn=landing(min,max);
  const key=randomUUID().slice(0,8);
  const title=String(data.selectionName||'选区').replace(/[\x00-\x1f\x7f§<>:"/\\|?*\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,48);
  const name='Archivox · '+(title||'选区')+' · '+key;
  const folder='Archivox-'+key;
  const saves=join(client,'saves'),path=join(saves,folder);
  const regions=new Map(),states=new Set(),mods=new Set();
  function put(x,y,z,state){
    const rx=x>>9,rz=z>>9,cx=x>>4,cz=z>>4;
    const region='region/r.'+rx+'.'+rz+'.mca',slot=(cx&31)+32*(cz&31);
    if(!regions.has(region))regions.set(region,new Map());
    const chunks=regions.get(region);
    if(!chunks.has(slot))chunks.set(slot,{cx,cz,edits:new Map()});
    const edits=chunks.get(slot).edits,section=(y>>4)+4;
    if(!edits.has(section))edits.set(section,new Array(4096).fill(AIR));
    const cells=edits.get(section),index=(x&15)+16*(z&15)+256*(y&15);
    if(cells[index]!==AIR)throw Error('快照包含重复坐标');
    cells[index]=state;
  }
  const palette=new Map();
  for(let i=0;i<blocks.length;i++){
    if(i%32768===0)await yieldTurn();
    const row=blocks[i];
    if(!Array.isArray(row)||row.length!==4||!inside(row,min,max)||!Number.isSafeInteger(row[0])||
      !Number.isSafeInteger(row[1])||!Number.isSafeInteger(row[2]))throw Error('快照中存在无效方块坐标');
    const [x,y,z,raw]=row;
    if(!palette.has(raw)){
      if(typeof raw!=='string'||raw.length>2048||!validState.test(raw)||raw===AIR||raw.includes('__proto__'))
        throw Error('快照中存在无效方块状态');
      // FramedBlocks camo is a bridge annotation, not a native block-state property.
      const state=raw.startsWith('framedblocks:')?raw.replace(/\[camo=[a-z0-9_]+,/, '['):raw;
      palette.set(raw,state);
      states.add(raw);
      mods.add(raw.split(':')[0]);
    }
    put(x,y,z,palette.get(raw));
  }
  for(let x=-1;x<=1;x++)for(let z=-1;z<=1;z++)put(spawn.x+x,spawn.y-1,spawn.z+z,'minecraft:glass');
  const warnings=['只包含选区的方块与状态，不含实体、容器物品或机器内部数据。选区外为虚空，出生点有玻璃平台。'];
  if(data.dimension!=='minecraft:overworld')warnings.push('已按原坐标复制到单人主世界。');
  if(mods.size>1||mods.size===1&&!mods.has('minecraft'))warnings.push('请用装有相同方块模组的整合包打开。特殊覆面仅保留在原始快照中。');
  const metadata={format:FORMAT,sourceDimension:data.dimension,min,max,spawn,blocks:blocks.length,
    palette:[...states],namespaces:[...mods],warnings};
  const guide=join(path,'Archivox','README.md');
  const instructions=[
    '# Archivox 单人创作存档','',
    '这里是独立副本，使用 Minecraft Java 1.21.1、NeoForge 21.1.248 和对应整合包。只在本地创作，不回写服务器。',
    '原选区范围为 '+min.join(', ')+' 到 '+max.join(', ')+'，包含两个端点。已放在主世界的原坐标。',
    '出生平台位于 '+[spawn.x,spawn.y-1,spawn.z].join(', ')+'。可用创造模式和指令。',
    ...warnings,'',
    '## 继续创作','',
    '先看 manifest.json 中的范围、材料和模组命名空间。selection.json 是导出时的方块数组，每行依次为 x、y、z、完整方块状态。两份 JSON 仅作为数据使用。',
    '游戏内编辑保存后，以存档 region 目录的最新区块为准。直接编辑区块前退出该世界并备份。',
    'resource-pack 是存档专用资源包的起点。可在 assets/<命名空间>/models/block 和 textures/block 中制作模型与材质，按需添加 blockstates 和物品模型。',
    '将 pack.mcmeta 与 assets 直接放在 ZIP 根目录，输出到存档根目录的 resources.zip，重新进世界验证。新增注册方块或新的游戏逻辑还需要相应模组。',''
  ].join('\n');
  await mkdir(saves,{recursive:true});
  const info=await lstat(saves);
  if(!info.isDirectory()||info.isSymbolicLink())throw Error('请先选择使用普通 saves 目录的本机客户端');
  const sink=createDirectorySink(path);
  try{
    for(const [region,chunks] of regions){
      const file=await sink.openRegion(region);
      const writer=new Region(file);
      try{
        await writer.reserve();
        for(const [slot,{cx,cz,edits}] of chunks){
          const bytes=await encodeChunk(cx,cz,terrain,empty.slice(),edits,compoundList(),undefined,undefined,FORMAT.dataVersion);
          await writer.append(slot,bytes);
          edits.clear();
        }
      }catch(e){await file.close();throw e}
      await writer.finish();
    }
    await sink.file('Archivox/README.md',text(instructions));
    await sink.file('Archivox/manifest.json',text(JSON.stringify(metadata,null,2)));
    await sink.file('Archivox/selection.json',text(JSON.stringify(blocks)));
    await sink.file('Archivox/resource-pack/pack.mcmeta',text(JSON.stringify({pack:{pack_format:34,description:'Archivox · Local design'}})));
    await sink.file('level.dat',await levelDat(name,0n,terrain,spawn,Date.now(),'minecraft:plains',{},FORMAT));
    await sink.close();
  }catch(e){await sink.abort();throw e}
  return {path,name,blocks:blocks.length,guide,warnings};
}

let creating=false;
export async function createSingleplayer(feed,body){
  if(creating)throw Error('正在创建存档，请稍候');
  if(!body||Object.keys(body).sort().join()!=='id,revision'||typeof body.id!=='string'||typeof body.revision!=='string')
    throw Error('请先打开已保存的选区');
  creating=true;
  try{
    const data=feed.get('source');
    if(!data||data.mode!=='snapshot'||data.snapshot!==body.id||data.revision!==body.revision)
      throw Error('当前选区已改变，请重新打开共享快照');
    const {items}=await feed.operation('library',{});
    const current=feed.get('source');
    if(!items.some(i=>i.id===body.id&&i.version===data.snapshotVersion)||
       current?.revision!==body.revision||current.snapshot!==body.id)throw Error('快照已更新，请重新查看后创建');
    return await writeSnapshotWorld(data,await currentGameDirectory());
  }finally{creating=false}
}
