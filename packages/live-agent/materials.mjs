import {readFile,writeFile,mkdir,rename,stat} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {file} from './map-config.mjs';
import {discoverClient,scanClient,gameDirectory} from './client-catalog.mjs';
import {camoMaterials} from './block-states.mjs';

const root=join(dirname(file),'archivox-materials'),cache=join(root,'cache'),settings=join(root,'client.json');
async function save(path,data){
  const tmp=path+'.'+randomUUID();
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  await writeFile(tmp,JSON.stringify(data),{mode:0o600});
  await rename(tmp,path);
}
const clean=(s,n=96)=>String(s||'').replace(/§.|[\x00-\x1f]/g,' ').trim().slice(0,n);
const read=async path=>JSON.parse(await readFile(path,'utf8'));
const categories=[
 ['照明与装饰',/light|lamp|torch|lantern|灯|火把|蜡烛/],
 ['家具与陈设',/chair|bench|table|carpet|shelf|furniture|sofa|desk|床|椅|凳|家具|桌|柜/],
 ['门窗与玻璃',/pane|glass|door|window|窗|玻璃|门/],
 ['建筑构件',/stairs|slab|fence|wall|frame|pillar|slope|roof|栏|楼梯|台阶|屋顶/],
 ['红石与机关',/redstone|piston|repeater|switch|lever|button|红石|活塞/],
 ['自然方块',/sapling|flower|leaves|grass|bush|crop|mushroom|vine|树苗|树叶|花朵/],
 ['染色方块',/concrete|wool|terracotta|混凝土|羊毛|陶瓦/],
 ['建筑方块',/stone|tile|brick|plank|_block|_wood|_log|砖|石|木板/]
];
const workstations=new Map(Object.entries({
  crafting_table:'工作台，用于合成，放在材料架或工具旁',
  smithing_table:'锻造台，用于装备升级和纹饰',
  cartography_table:'制图台，用于地图制作和扩展',
  loom:'织布机，用于制作旗帜图案，注意正面朝向',
  stonecutter:'切石机，用于加工石材，安排在作业区',
  grindstone:'砂轮，用于修理和祛魔，检查支架朝向和固定面'
}));
function use(b){
  const text=b.id+' '+b.name;
  const station=b.id.startsWith('minecraft:')&&workstations.get(b.id.slice(10));
  if(station)return '可交互 · '+station+'，留出可到达的操作位';
  if(b.id==='framedblocks:framed_slope')return '覆面斜坡，适合曲面屋檐和坡顶，下半坡的高端为 facing，必须指定 camo';
  if(b.id==='framedblocks:framed_panel')return '覆面竖板，适合障子、薄墙、柜侧和窗格，面板靠 facing 一侧，必须指定 camo';
  if(b.id.startsWith('framedblocks:'))return '薄板、斜面收边，按朝向和覆面材质设计';
  if(b.id.startsWith('minecraft:potted_'))return '盆景，摆在有承托的案头、窗台或廊下';
  if(b.id.endsWith('_carpet'))return '薄地毯或坐垫，需下方承托';
  if(b.id.startsWith('cluttered:')&&b.id.includes('bookshelf'))return '带书或摆件的装饰架，适合书房和茶室，不作容器';
  if(b.id.startsWith('cluttered:')&&b.id.includes('wallpaper'))return '室内墙纸，可在墙脚和墙顶搭配相应饰边';
  if(b.id.startsWith('mcwpaths:'))return '薄型铺路构件，先检查与相邻路面之间的高差';
  if(b.id.startsWith('yuushya:')&&b.id.includes('framed_'))return '带边框的木饰面，用于裙墙和门头分格';
  if(b.light>0||/lamp|lantern|灯/.test(text))return '室内照明、沿路布灯或立面点光'+(b.light?'，亮度 '+b.light:'');
  if(/stairs|roof|楼梯/.test(text))return '楼梯或屋檐，检查朝向和上下半部';
  if(/slab|台阶/.test(text))return '半格收边、铺装或檐口';
  if(/glass|window|pane|玻璃/.test(text))return '采光与隔断，注意相邻连接';
  if(/bench|chair|sofa|椅|长凳/.test(text))return '室内座椅或庭院休息区，预留进出通道';
  if(/table|desk|桌/.test(text))return '室内桌面，周边预留座位';
  if(/fence|wall|栏杆/.test(text))return '围墙或栏杆，检查连接状态';
  if(/tile|paving|地砖/.test(text))return '铺地、台基或立面饰面';
  if(/log|pillar|原木|柱/.test(text))return '立柱、梁或竖向分格，注意轴向';
  if(/brick|plank|stone|砖|石/.test(text))return '墙面、基础或铺装';
  if(b.blockEntity)return '含方块实体，需专用适配';
  return b.solid?'实体构件或饰面':'按方块属性和标签核实用途';
}
export function policyGuard(policy){
  const mods=new Set(policy.disabledMods),blocks=new Set(policy.disabledBlocks),supported=new Set(policy.supported);
  function check(id){
    if(id==='minecraft:air')return;
    if(mods.has(id.split(':')[0])||blocks.has(id))throw Error('玩家已禁用材料 '+id);
    if(!supported.has(id))throw Error('服务器不支持材料 '+id);
  }
  return changes=>{
    const targets=new Set(changes.map(c=>c[4]));
    for(const state of targets){
      check(state.split('[')[0]);
      const camo=state.match(/[\[, ]camo=([a-z0-9_./-]+)/);
      if(camo)check('minecraft:'+camo[1]);
    }
  };
}
export function combine(scan,runtime,policy){
  const mods=new Map(),disabledMods=new Set(policy.disabledMods),disabled=new Set(policy.disabledBlocks);
  const supported=new Set(policy.supported),icons=new Map(),items=[];
  const live=new Map(runtime?.blocks.map(b=>[b.id,b])||[]);
  const assets=new Map(scan.blocks.map(b=>[b.id,b]));
  const descriptors=new Map([...scan.mods,...(runtime?.mods||[])].map(m=>[m.id,m]));
  const ids=runtime?live.keys():assets.keys();
  for(const id of ids){
    if(id==='minecraft:air'||!/^[-\w.]+:[-\w./]+$/.test(id))continue;
    const a=assets.get(id),r=live.get(id);
    if(!a&&!r)continue;
    const mod=id.split(':')[0],m=descriptors.get(mod);
    if(!mods.has(mod))mods.set(mod,{id:mod,name:clean(m?.name)||mod,description:clean(m?.description,350),version:clean(m?.version),enabled:!disabledMods.has(mod)});
    const name=clean(r?.name&&r.name!==id?r.name:a?.name)||id;
    const key=id+' '+name;
    const tabs=[...new Set((r?.tabs||[]).map(t=>clean(t)).filter(Boolean))];
    const category=categories.find(([,re])=>re.test(key))?.[0]||'其他方块';
    const active=supported.has(id)&&(!runtime||!!r);
    const reason=active?'':runtime&&!r?'仅有资源，未在客户端注册':r?.blockEntity?'方块实体需要专用适配':r?.fluid?'含流体，暂不支持':'服务器未开放此方块';
    let icon=null;
    if(a?.texture){
      const image=basename(a.texture);
      if(/^[a-f0-9]{64}\.png$/.test(image)&&resolve(a.texture)===join(cache,'textures',image)){
        icon='/material-icon/'+image;icons.set(icon,a.texture);
      }
    }
    const row={id,mod,name,category,tabs,icon,usage:use({...r,id,name}),allowed:!disabled.has(id),supported:active,reason};
    items.push(row);
  }
  const covers=camoMaterials.filter(name=>!disabledMods.has('minecraft')&&
    supported.has('minecraft:'+name)&&!disabled.has('minecraft:'+name)&&(!runtime||live.has('minecraft:'+name)));
  const enabled=b=>b.allowed&&b.supported&&mods.get(b.mod).enabled&&(!b.id.startsWith('framedblocks:')||covers.length>0);
  return {mods:[...mods.values()],blocks:items,icons,enabled,detail:b=>{
    const a=assets.get(b.id),r=live.get(b.id);
    let properties=r?.properties||a?.properties;
    if(b.id.startsWith('another_furniture:')&&b.supported)properties={facing:['north','east','south','west']};
    if(b.id.startsWith('framedblocks:')&&b.supported)properties={camo:covers,facing:['north','east','south','west'],...(b.id.endsWith('slope')?{half:['bottom','top']}:{})};
    return {...b,enabled:enabled(b),modName:mods.get(b.mod).name,description:clean(r?.description||a?.description,220),
      properties,defaults:r?.defaults,model:a?.model,tags:(r?.tags||a?.tags||[]).slice(0,14),light:r?.light,solid:r?.solid,blockEntity:r?.blockEntity};
  }};
}

let last,pending,icons=new Map();
export async function currentGameDirectory(){
  const preferred=(await read(settings).catch(()=>({}))).path;
  return gameDirectory(await discoverClient(preferred));
}
async function resolveScan(options){
  const explicit=Object.hasOwn(options,'clientPath');
  if(explicit&&(typeof options.clientPath!=='string'||options.clientPath.length>1000||/^[\\/]{2}/.test(options.clientPath)))throw Error('请选择本机客户端目录');
  const preferred=explicit?options.clientPath.trim():(await read(settings).catch(()=>({}))).path;
  const path=await discoverClient(preferred);
  if(!explicit&&!options.rescan&&last?.path===path&&Date.now()-last.at<20000)return last;
  const scan=await scanClient(path,cache);
  const exportFile=join(root,'runtime',scan.fingerprint+'.json');
  let runtime=null;
  if(options.importFile){
    const data=await read(options.importFile);
    if(!Array.isArray(data.blocks)||!data.blocks.length||!Array.isArray(data.mods))throw Error('无效客户端注册表');
    await save(exportFile,data);
  }
  try{
    if((await stat(exportFile)).size<128*1024*1024)runtime=await read(exportFile);
  }catch{}
  if(explicit)await save(settings,{path:preferred?path:""});
  return last={path,scan,runtime,at:Date.now()};
}
async function load(options={}){
  if(pending){
    if(!Object.keys(options).length)return pending;
    await pending.catch(()=>{});
  }
  pending=resolveScan(options);
  try{return await pending}finally{pending=null}
}
export async function iconFile(path){return icons.get(path)}
export async function materialPage(policy,body){
  const options={rescan:body.rescan===true};
  if(Object.hasOwn(body,'clientPath'))options.clientPath=body.clientPath;
  const {scan,path,runtime}=await load(options);
  const result=combine(scan,runtime,policy);icons=result.icons;
  return {clientPath:path,mods:result.mods,blocks:result.blocks,revision:policy.revision,
    stats:{...scan.stats,runtime:!!runtime,issues:scan.issues.length},issues:scan.issues.slice(0,12)};
}
export async function searchMaterials(policy,{query='',mod='',limit=24,includeDisabled=false}={}){
  const {scan,path,runtime}=await load();
  const result=combine(scan,runtime,policy);
  const words=query.toLowerCase().trim().split(/\s+/);
  const modNames=new Map(result.mods.map(m=>[m.id,m.name]));
  const found=result.blocks.filter(b=>(includeDisabled||result.enabled(b))&&(!mod||b.mod===mod)&&
    words.every(key=>[b.id,b.name,b.category,b.usage,modNames.get(b.mod),...b.tabs].join(' ').toLowerCase().includes(key)));
  return {clientPath:path,runtime:!!runtime,total:found.length,revision:policy.revision,
    mods:result.mods.filter(m=>m.id===mod||(!mod&&m.enabled&&found.some(b=>b.mod===m.id))).map(m=>({...m,description:m.description.slice(0,120)})).slice(0,32),
    blocks:found.slice(0,Math.max(1,Math.min(limit,50))).map(result.detail)};
}
export async function designMaterials(policy,wish=''){
  const {scan,runtime}=await load();
  const index=combine(scan,runtime,policy);
  const usable=index.blocks.filter(index.enabled),groups=new Map();
  const info=new Map(index.mods.map(m=>[m.id,m]));
  const keywords=wish.toLowerCase().match(/交互|工作台|工坊|织布|制图|切石|砂轮|框架|斜坡|面板|盆景|坐垫|门窗|采光|窗|玻璃|铺地|地砖|铺装|台阶|装饰|灯|室内|椅|桌|屋顶|屋檐|楼梯|柱|墙|栏杆|石|砖|木|[a-z0-9_]+/g)||[];
  if(/功能|生活|工坊|有人居住/.test(wish))keywords.push('交互');
  const score=b=>(wish.includes(b.name)||wish.includes(b.id)?100:0)+keywords.filter(w=>(b.name+b.usage+b.id).toLowerCase().includes(w)).length;
  for(const row of usable){
    if(!groups.has(row.mod))groups.set(row.mod,[]);
    const group=groups.get(row.mod);
    group.push(row);
  }
  for(const rows of groups.values())rows.sort((a,b)=>score(b)-score(a));
  const groupsData=[...groups].sort(([a],[b])=>Number(wish.includes(b))-Number(wish.includes(a)));
  return {available:usable.map(b=>b.id),revision:policy.revision,enabled:usable.length,runtime:!!runtime,disabledMods:policy.disabledMods,
    disabledBlocks:policy.disabledBlocks.slice(0,80),
    palette:groupsData.slice(0,32).map(([mod,rows])=>({mod,name:info.get(mod).name,count:rows.length,
      description:info.get(mod).description.slice(0,120),
      samples:rows.slice(0,mod==='minecraft'?5:3).map(b=>{
        const {properties,light}=index.detail(b);
        return {id:b.id,name:b.name,usage:b.usage,category:b.tabs[0]||b.category,
          light:light||undefined,properties:properties&&Object.keys(properties).length?properties:undefined};
      })}))};
}
if(import.meta.main){
  const [importFile,clientPath]=process.argv.slice(2);
  if(!importFile||!clientPath)throw Error('需要客户端注册表和对应游戏目录');
  const {scan,path,runtime}=await load({importFile,clientPath});
  console.log(path,scan.stats,runtime.blocks.length);
}
