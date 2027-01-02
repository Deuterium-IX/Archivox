import {readFile,writeFile,mkdir,rename,stat} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {file} from './map-config.mjs';
import {discoverClient,scanClient,gameDirectory} from './client-catalog.mjs';
import {camoMaterials} from './block-states.mjs';
import {addModelFacts} from './client-models.mjs';
import {decodeTexture} from '../mod-resources/src/png-tones.ts';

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
 ['照明与装饰',/glowstone|lamp|torch|lantern|灯|火把|蜡烛/],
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
  // A namespace such as farmersdelight must not classify its crates as lights.
  const [,path]=b.id.split(':');
  const text=path+' '+b.name;
  const station=b.id.startsWith('minecraft:')&&workstations.get(b.id.slice(10));
  if(station)return '可交互 · '+station+'，留出可到达的操作位';
  if(b.id==='framedblocks:framed_slope')return '覆面斜坡，适合曲面屋檐和坡顶，下半坡的高端为 facing，必须指定 camo';
  if(b.id==='framedblocks:framed_panel')return '覆面竖板，用于薄墙、柜侧或窗框，面板贴 facing 一侧。必须指定 camo，另留窗洞';
  if(b.id==='framedblocks:framed_slope_slab')return '覆面半坡，单格升高半格。top_half 选择所在半格，half 控制倒置，适合曲面屋檐';
  if(b.id==='framedblocks:framed_elevated_slope_slab')return '覆面半坡带半格底座，适合与低半坡接成缓坡屋面';
  if(b.id==='framedblocks:framed_layered_cube')return '覆面分层薄板，厚度为 layers / 8，用于屋脊压边与细部';
  if(/^yuushya:gray_tile_(lower|upper)$/.test(b.id))return '灰色筒瓦，沿 facing 方向依次用 lower 与 upper 衔接成两格升一格的瓦屋顶，留意瓦垄搭接';
  if(b.id.startsWith('framedblocks:'))return '框架形体由模组动态生成，先核对服务器支持的形状与覆面';
  if(b.id==='minecraft:tinted_glass')return '遮光玻璃，可透视但阻挡光照，适合暗室';
  if(b.id==='minecraft:glass'||b.id.startsWith('minecraft:')&&path.endsWith('_stained_glass'))
    return '整格玻璃，适合天窗和幕墙采光，保留门窗开口';
  if(b.id==='minecraft:lantern'||b.id==='minecraft:soul_lantern')return '照明，可落地或以 hanging=true 吊挂，检查支撑';
  if(b.id==='minecraft:chain')return '细链，按 axis 指定延伸方向，吊灯上方用竖链';
  if(b.id==='minecraft:iron_bars'||b.tags?.includes('c:glass_panes')||path.endsWith('_pane'))
    return '薄片隔断，按邻接设置东南西北连接，无通行开口'+(path==='iron_bars'?'':'，适合窗格采光');
  if(b.id.startsWith('minecraft:')&&path.endsWith('_fence'))return '栅栏，按邻接设置四向连接，碰撞高于可见栏杆，勿占用通道';
  if(b.id.startsWith('minecraft:')&&path.endsWith('_leaves'))return '树冠或绿篱，保留疏密和树干支撑，设置 persistent=true';
  if(b.id.startsWith('another_furniture:')&&b.supported){
    if(path.endsWith('_table'))return '桌面和桌腿组合模型，按 facing 布置，检查拼桌后桌腿和座位净距';
    return '座椅，按 facing 朝向桌面或景观，前方留出进出空间';
  }
  if(b.id.startsWith('minecraft:potted_'))return '盆景，摆在有承托的案头、窗台或廊下';
  if(b.id.endsWith('_carpet'))return '薄地毯或坐垫，需下方承托';
  if(b.id.startsWith('cluttered:')&&b.id.includes('bookshelf'))return '带书或摆件的装饰架，适合书房和茶室，不作容器';
  if(b.id.startsWith('cluttered:')&&b.id.includes('wallpaper'))return '室内墙纸，可在墙脚和墙顶搭配相应饰边';
  if(b.id==='cluttered:wicker_block')return '编织饰面，适合席面、坐席地台与隔断，注意纹理拼接';
  if(b.id.startsWith('cluttered:')&&path.includes('window')&&b.supported)return '整格窗体，窗格由贴图表现，适合采光或屏风，不能通行';
  if(b.id.startsWith('mcwpaths:'))return '薄型铺路构件，先检查与相邻路面之间的高差';
  if(b.id.startsWith('mcwroofs:')&&path.endsWith('_roof_block'))return '整格屋顶瓦材，坡面另用斜坡或楼梯塑形';
  if(b.id.startsWith('yuushya:')&&path.includes('framed_'))return '整格镶框木饰面，用于裙墙和门头分格，无 camo 覆面属性';
  if(/^(farmersdelight|farmersrespite|fruitsdelight|veggiesdelight|bakeries|yeastnfeast)$/.test(b.mod)&&
    /(_crate|_sack|_bag)$|^bag_of_/.test(path))return '食材陈列，适合备餐间或仓库，不能代替可开合的储物容器';
  if(b.light>0||/lamp|lantern|灯/.test(text))return '室内照明、沿路布灯或立面点光'+(b.light?'，亮度 '+b.light:'');
  if(b.kind==='StairBlock'||b.tags?.includes('minecraft:stairs')||/stairs|楼梯/.test(text))return '楼梯或屋檐，facing 指向高端，half 控制倒置，shape 指定转角';
  if(b.kind==='SlabBlock'||b.tags?.includes('minecraft:slabs')||/slab|台阶/.test(text))return '半格收边、铺装或檐口，type 选择上半、下半或双层';
  if(/glass|window|pane|玻璃/.test(text))return '采光与隔断，注意相邻连接';
  if(b.tags?.includes('another_furniture:seats')||/bench|chair|sofa|椅|长凳/.test(text))return '室内座椅或庭院休息区，预留进出通道';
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
    const key=id.split(':')[1]+' '+name;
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
    const row={id,mod,name,category,tabs,icon,usage:use({...r,id,name,mod,supported:active}),allowed:!disabled.has(id),supported:active,reason};
    items.push(row);
  }
  const covers=camoMaterials.filter(name=>!disabledMods.has('minecraft')&&
    supported.has('minecraft:'+name)&&!disabled.has('minecraft:'+name)&&(!runtime||live.has('minecraft:'+name)));
  const restriction=b=>b.reason||(!mods.get(b.mod).enabled?'玩家已停用该模组':
    !b.allowed?'玩家已停用该方块':b.mod==='framedblocks'&&!covers.length?'没有可用覆面':'');
  const enabled=b=>!restriction(b);
  return {mods:[...mods.values()],blocks:items,icons,enabled,detail:b=>{
    const a=assets.get(b.id),r=live.get(b.id);
    let properties=r?.properties||a?.properties;
    if(b.id.startsWith('another_furniture:')&&b.supported)properties={facing:['north','east','south','west']};
    if(b.id.startsWith('framedblocks:')&&b.supported){
      const horizontal=['north','east','south','west'];
      properties={camo:covers,facing:horizontal};
      if(b.id.includes('slope'))properties.half=['bottom','top'];
      if(b.id==='framedblocks:framed_slope_slab')properties.top_half=['false','true'];
      if(b.id==='framedblocks:framed_layered_cube'){
        properties.facing=[...horizontal,'up','down'];
        properties.layers=['1','2','3','4','5','6','7','8'];
      }
    }
    if(b.supported&&/^yuushya:gray_tile_(lower|upper)$/.test(b.id))
      properties={facing:['north','east','south','west'],form:['0'],pos:['middle','none','left','right'],waterlogged:['false']};
    if(b.supported&&properties?.waterlogged)properties={...properties,waterlogged:['false']};
    if(b.supported&&b.id.endsWith('_leaves')&&properties?.persistent)properties={...properties,persistent:['true']};
    // The registry can describe many more states than the bridge accepts.
    // Never suggest raw type, solid, glowing, variant, etc. as writable defaults.
    const defaults=r?.defaults&&Object.fromEntries(Object.entries(r.defaults)
      .filter(([name,value])=>properties?.[name]?.includes(value)));
    return {...b,enabled:enabled(b),reason:restriction(b),modName:mods.get(b.mod).name,description:clean(r?.description||a?.description,220),
      properties,defaults,model:a?.model,kind:r?.kind,render:r?.render,tags:(r?.tags||[]).slice(0,14),
      light:r?.light,solid:r?.solid,blockEntity:r?.blockEntity};
  }};
}

const evidence='usage 是用途建议。light 是默认发光等级，solid 不是碰撞箱。renderBounds 是代表状态的静态模型边界，每格 16 单位。框架以形状和 camo 为准。texture 只统计代表贴图首帧，lumaStdDev 为不透明像素亮度的标准差（0–255 标度），小值通常更素净。swatch 为图中从 1 开始的行列，每项平铺 3×2 次，未模拟光照。仅 enabled=true 可选。';
// Only read validated local cache entries. Cache measurements by asset hash,
// not by block name, so a changed texture in a new jar gets a fresh reading.
const measurements=new Map();
export function measureTexture(bytes){
  const image=decodeTexture(bytes,n=>n<=262144);
  if(!image)return;
  const {width,height,pixels}=image;
  let clear=0,partial=0,opaque=0,sum=0,squares=0;
  for(let i=3;i<pixels.length;i+=4){
    if(!pixels[i])clear++;
    else if(pixels[i]<255)partial++;
    else{
      const luma=.2126*pixels[i-3]+.7152*pixels[i-2]+.0722*pixels[i-1];
      opaque++;sum+=luma;squares+=luma*luma;
    }
  }
  const contrast=opaque>1?Math.sqrt(Math.max(0,squares/opaque-(sum/opaque)**2)):undefined;
  return {width,height,clearPixels:clear,translucentPixels:partial,
    ...(contrast===undefined?{}:{lumaStdDev:Math.round(contrast*10)/10})};
}
async function describe(index,row){
  const detail=index.detail(row),path=index.icons.get(row.icon);
  // A bare frame's checker texture is unrelated to its chosen camouflage.
  if(path&&row.mod!=='framedblocks'){
    if(!measurements.has(path)){
      if(measurements.size>=512)measurements.delete(measurements.keys().next().value);
      measurements.set(path,stat(path).then(info=>info.size<=512*1024?readFile(path).then(measureTexture):undefined).catch(()=>undefined));
    }
    detail.texture=await measurements.get(path);
  }
  return detail;
}

// Compare repeated texture patterns, not bare frame placeholders. Only decode
// locally indexed PNGs. Block names and other mod text never enter the SVG.
export async function materialSheet(blocks,icons){
  const slots=[];
  for(const b of blocks){
    if(slots.length===16)break;
    const path=icons.get(b.icon);
    if(!path||!b.texture||b.mod==='framedblocks')continue;
    try{
      if((await stat(path)).size>512*1024)continue;
      const bytes=await readFile(path);
      if(!decodeTexture(bytes,n=>n<=262144))continue;
      slots.push({b,png:bytes.toString('base64')});
    }catch{/* The client cache may have been refreshed. */}
  }
  if(!slots.length)return;
  const {Resvg}=await import('@resvg/resvg-js');
  const cols=Math.min(4,slots.length),w=cols*200,h=Math.ceil(slots.length/cols)*136;
  const body=slots.map(({b,png},i)=>{
    const col=i%cols,row=Math.floor(i/cols);
    b.swatch={row:row+1,column:col+1};
    const tile='<svg width="64" height="64" overflow="hidden"><image image-rendering="optimizeSpeed" width="64" height="64" preserveAspectRatio="xMinYMin slice" href="data:image/png;base64,'+png+'"/></svg>';
    return '<g transform="translate('+(4+200*col)+' '+(4+136*row)+')"><defs><g id="t'+i+'">'+tile+'</g></defs>'+
      Array.from({length:6},(_,j)=>'<use href="#t'+i+'" x="'+(j%3*64)+'" y="'+(j<3?0:64)+'"/>').join('')+'</g>';
  }).join('');
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'"><rect width="100%" height="100%" fill="#999"/>'+body+'</svg>';
  return new Resvg(svg,{font:{loadSystemFonts:false}}).render().asPng();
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
export async function load(options={}){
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
  return {clientPath:path,mods:result.mods,blocks:result.blocks,coverIds:camoMaterials.map(name=>'minecraft:'+name),revision:policy.revision,
    stats:{...scan.stats,runtime:!!runtime,issues:scan.issues.length},issues:scan.issues.slice(0,12)};
}
export async function searchMaterials(policy,args={}){
  return queryCatalog(await load(),policy,args);
}
function coverage(rows,enabled){
  let supported=0,usable=0;
  for(const b of rows){if(b.supported)supported++;if(enabled(b))usable++}
  return {client:rows.length,supported,enabled:usable};
}
export async function queryCatalog({scan,path,runtime},policy,{query='',mod='',limit=24,offset=0,includeDisabled=false,ids,swatches=false}={}){
  const result=combine(scan,runtime,policy);
  const words=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const modNames=new Map(result.mods.map(m=>[m.id,m.name]));
  const registry=new Map(runtime?.blocks.map(b=>[b.id,b])||[]);
  const matches=result.blocks.filter(b=>{
    if(mod&&b.mod!==mod||ids&&!ids.includes(b.id))return false;
    if(!words.length)return true;
    const r=registry.get(b.id);
    const text=[b.id,b.name,b.category,b.usage,modNames.get(b.mod),...b.tabs,r?.kind,...(r?.tags||[])].join(' ').toLowerCase();
    return words.every(key=>text.includes(key));
  });
  if(ids)matches.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  const found=includeDisabled?matches:matches.filter(result.enabled);
  const selected=found.slice(offset,offset+Math.max(1,Math.min(limit,50)));
  const blocks=await Promise.all(selected.map(b=>describe(result,b)));
  await addModelFacts(blocks,{scan,runtime});
  const pageMods=new Set(selected.map(b=>b.mod));
  const sheet=swatches?await materialSheet(blocks,result.icons):undefined;
  return {clientPath:path,runtime:!!runtime,total:found.length,offset,
    nextOffset:offset+blocks.length<found.length?offset+blocks.length:null,
    coverage:coverage(matches,result.enabled),revision:policy.revision,evidence,sheet,
    mods:result.mods.filter(m=>m.id===mod||pageMods.has(m.id)).map(m=>({...m,description:m.description.slice(0,120)})),
    blocks};
}
export async function designMaterials(policy,wish=''){
  const {scan,runtime}=await load();
  return designGuide(scan,runtime,policy,wish);
}
export async function designGuide(scan,runtime,policy,wish=''){
  const index=combine(scan,runtime,policy);
  const usable=index.blocks.filter(index.enabled),groups=new Map();
  const info=new Map(index.mods.map(m=>[m.id,m]));
  const keywords=new Set(wish.toLowerCase().match(/交互|工作台|工坊|织布|制图|切石|砂轮|框架|斜坡|面板|盆景|坐垫|采光|天窗|窗|玻璃|隔断|透视|遮光|照明|铺地|地砖|铺装|台阶|装饰|灯|室内|椅|桌|屋顶|屋檐|楼梯|柱|墙|栏杆|石|砖|木|[a-z0-9_]+/g));
  if(/功能|工坊|交互/.test(wish))keywords.add('可交互');
  if(/坡顶|屋面|屋顶|屋檐|瓦面|筒瓦|唐破风|瓦顶/.test(wish)){
    keywords.add('斜坡');
    keywords.add('筒瓦');
  }
  if(/圆润|弧形|圆弧|缓坡|曲面|唐破风|翘檐/.test(wish)){
    keywords.add('曲面');
    keywords.add('半坡');
    keywords.add('缓坡');
  }
  if(/素净|素色|整洁|纯色|朱墙|红墙|粉墙|抹灰/.test(wish)){
    const colors=[];
    if(/朱|红/.test(wish))colors.push('red');
    if(/白|粉墙/.test(wish))colors.push('white');
    if(!colors.length)keywords.add('concrete');
    for(const color of colors){
      keywords.add(color+'_concrete');
      keywords.add(color+'_terracotta');
      keywords.add(color+'_wool');
    }
  }
  if(/屏风|薄墙|隔断/.test(wish))keywords.add('竖板');
  if(/道路|参道|街道|步道/.test(wish))keywords.add('铺路');
  if(/书房|图书馆/.test(wish))keywords.add('书房');
  if(/采光|透光|天窗/.test(wish))keywords.add('采光');
  const daylight=keywords.has('采光')&&!keywords.has('遮光');
  // Prefer a suitable construction detail over several colours of the same piece.
  const rank=new Map();
  for(const row of usable){
    const text=(row.name+row.usage+row.id).toLowerCase();
    let score=wish.includes(row.name)||wish.includes(row.id)?100:0;
    for(const term of keywords)if(text.includes(term))score+=term.length>1?4:1;
    if(row.id.endsWith('_concrete')&&keywords.has(row.id.split(':')[1]))score+=5;
    if(daylight&&row.id==='minecraft:tinted_glass')score-=12;
    rank.set(row,score);
    if(!groups.has(row.mod))groups.set(row.mod,[]);
    groups.get(row.mod).push(row);
  }
  for(const rows of groups.values()){
    rows.sort((a,b)=>rank.get(b)-rank.get(a));
    const seen=new Set();
    for(const b of rows){
      if(seen.has(b.usage))rank.set(b,rank.get(b)-3);
      seen.add(b.usage);
    }
    rows.sort((a,b)=>rank.get(b)-rank.get(a));
  }
  const groupsData=[...groups].sort(([a,x],[b,y])=>Number(wish.includes(b))-Number(wish.includes(a))||rank.get(y[0])-rank.get(x[0]));
  async function sample(b){
    const {properties,light,texture,model,kind,solid}=await describe(index,b);
    return {id:b.id,name:b.name,usage:b.usage,category:b.tabs[0]||b.category,
      kind,solid,light,model:b.mod==='framedblocks'?undefined:model,texture,
      properties:properties&&Object.keys(properties).length?properties:undefined};
  }
  const guide={available:usable.map(b=>b.id),revision:policy.revision,enabled:usable.length,runtime:!!runtime,disabledMods:policy.disabledMods,evidence,
    coverage:coverage(index.blocks,index.enabled),sampleNote:'仅展示部分样本。可用范围由服务器支持、玩家设置和本机资源共同决定。',
    disabledBlocks:policy.disabledBlocks.slice(0,80),
    palette:await Promise.all(groupsData.slice(0,32).map(async ([mod,rows])=>({mod,name:info.get(mod).name,count:rows.length,
      description:info.get(mod).description.slice(0,120),
      samples:await Promise.all(rows.slice(0,mod==='minecraft'?5:3).map(sample))})))};
  await addModelFacts(guide.palette.flatMap(m=>m.samples),{scan,runtime});
  return guide;
}
if(import.meta.main){
  const [importFile,clientPath]=process.argv.slice(2);
  if(!importFile||!clientPath)throw Error('需要客户端注册表和对应游戏目录');
  const {scan,path,runtime}=await load({importFile,clientPath});
  console.log(path,scan.stats,runtime.blocks.length);
}
